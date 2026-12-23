
// FIREBASE IMPORTIEREN

import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import {
    getAuth,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
    getFirestore,
    collection,
    doc,
    getDocFromServer,
    onSnapshot,
    query,
    orderBy,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";


// FIREBASE KONFIGURATION

const firebaseConfig = {
    apiKey: "AIzaSyDuQpgwyQed6ctLxSBiLf_xOIGBRmcIl5A",
    authDomain: "kuehlschrank-app-19c25.firebaseapp.com",
    projectId: "kuehlschrank-app-19c25",
    storageBucket: "kuehlschrank-app-19c25.firebasestorage.app",
    messagingSenderId: "713413568987",
    appId: "1:713413568987:web:a5398419f064ea98ba9ffe"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);

let produkte = [];
let journal = [];

let modus = "Zugang";
let scanner = null;
let barcodeErkannt = false;

let freigeschaltet = false;
let produkteOnline = false;
let journalOnline = false;
let beschaeftigt = false;
let abonnements = [];
let sitzung = 0;


// BENUTZER ANMELDEN

$("loginForm").addEventListener("submit", async event => {

    event.preventDefault();

    $("loginButton").disabled = true;
    $("loginStatus").textContent = "Anmeldung läuft ...";

    try {

        await signInWithEmailAndPassword(
            auth,
            $("email").value.trim(),
            $("passwort").value
        );

    } catch (fehler) {

        console.error(fehler);

        $("loginStatus").textContent =
            "Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.";

        $("loginButton").disabled = false;

    } finally {

        $("passwort").value = "";
    }
});


// BENUTZER ABMELDEN

$("abmelden").addEventListener("click", async () => {

    try {
        await signOut(auth);
    } catch (fehler) {
        $("syncStatus").textContent =
            "Abmeldung fehlgeschlagen.";
    }
});


// ANMELDUNG UND MITGLIEDSCHAFT PRÜFEN

onAuthStateChanged(auth, async benutzer => {

    const aktuelleSitzung = ++sitzung;

    abonnements.forEach(beenden => beenden());
    abonnements = [];

    freigeschaltet = false;
    produkteOnline = false;
    journalOnline = false;
    beschaeftigt = false;

    produkte = [];
    journal = [];

    $("appBereich").hidden = true;
    $("loginBereich").hidden = false;

    $("bestand").replaceChildren();
    $("journalTabelle").replaceChildren();
    $("suchStatus").textContent = "";
    $("buchung").reset();

    await scannerStoppen(false);

    if (aktuelleSitzung !== sitzung) return;

    $("kontoBereich").hidden = !benutzer;
    $("loginForm").hidden = !!benutzer;

    if (!benutzer) {

        $("benutzerEmail").textContent = "";
        $("loginButton").disabled = false;

        $("loginStatus").textContent =
            "Bitte melde dich mit deinem Benutzerkonto an.";

        return;
    }

    $("benutzerEmail").textContent = benutzer.email || "";

    $("loginStatus").textContent =
        "Zugriffsberechtigung wird geprüft ...";

    try {

        const mitglied = await getDocFromServer(
            doc(db, "Mitglieder", benutzer.uid)
        );

        if (aktuelleSitzung !== sitzung) return;

        if (!mitglied.exists() ||
            mitglied.data().aktiv !== true) {

            $("loginStatus").textContent =
                "Dein Konto wurde noch nicht freigeschaltet.";

            return;
        }

        freigeschaltet = true;

        $("loginBereich").hidden = true;
        $("appBereich").hidden = false;

        modusWaehlen("Zugang");

        datenbankVerbinden(aktuelleSitzung);

    } catch (fehler) {

        console.error(fehler);

        $("loginStatus").textContent =
            "Zugriff konnte nicht geprüft werden. "
            + "Bitte Internetverbindung kontrollieren.";
    }
});


// LIVE-DATENBANK VERBINDEN

function datenbankVerbinden(aktuelleSitzung) {

    aktualisieren();

    const bestandAbo = onSnapshot(

        collection(db, "produkte"),

        { includeMetadataChanges: true },

        snapshot => {

            if (aktuelleSitzung !== sitzung) return;

            produkte = snapshot.docs.map(dokument => ({
                id: dokument.id,
                ...dokument.data()
            }));

            produkteOnline = !snapshot.metadata.fromCache;

            aktualisieren();
        },

        fehler => datenbankFehler(fehler, aktuelleSitzung)
    );

    abonnements.push(bestandAbo);

    const journalAbfrage = query(
        collection(db, "journal"),
        orderBy("zeit", "desc")
    );

    const journalAbo = onSnapshot(

        journalAbfrage,

        { includeMetadataChanges: true },

        snapshot => {

            if (aktuelleSitzung !== sitzung) return;

            journal = snapshot.docs.map(dokument =>
                dokument.data({
                    serverTimestamps: "estimate"
                })
            );

            journalOnline = !snapshot.metadata.fromCache;

            journalAnzeigen();

            aktualisieren();
        },

        fehler => datenbankFehler(fehler, aktuelleSitzung)
    );

    abonnements.push(journalAbo);
}


// VERBINDUNGSSTATUS

function istOnline() {

    return freigeschaltet &&
        produkteOnline &&
        journalOnline;
}

function aktualisieren() {

    const online = istOnline();

    $("syncStatus").textContent = online
        ? "🟢 Live mit der Familien-Datenbank verbunden"
        : "🔵 Verbindung wird hergestellt / Offline";

    $("syncStatus").classList.toggle("online", online);

    $("buchungsButton").disabled =
        !online || beschaeftigt;

    bestandAnzeigen();
}

function datenbankFehler(fehler, aktuelleSitzung) {

    if (aktuelleSitzung !== sitzung) return;

    console.error(fehler);

    produkteOnline = false;
    journalOnline = false;

    aktualisieren();

    if (fehler.code === "permission-denied") {

        abonnements.forEach(beenden => beenden());
        abonnements = [];

        freigeschaltet = false;
        produkte = [];
        journal = [];

        $("appBereich").hidden = true;
        $("loginBereich").hidden = false;

        $("loginStatus").textContent =
            "Kein Zugriff auf die Datenbank.";

        scannerStoppen(false);

    } else {

        $("syncStatus").textContent =
            "Datenbankfehler. Bitte Seite neu laden.";
    }
}


// ZUGANG UND ENTNAHME

$("zugang").addEventListener("click", () => {
    modusWaehlen("Zugang");
});

$("entnahme").addEventListener("click", () => {
    modusWaehlen("Entnahme");
});

function modusWaehlen(neuerModus) {

    modus = neuerModus;

    const istZugang = modus === "Zugang";

    $("zugang").classList.toggle("aktiv", istZugang);
    $("entnahme").classList.toggle("aktiv", !istZugang);

    $("mhd").hidden = !istZugang;
    $("mhdLabel").hidden = !istZugang;

    $("buchungsButton").textContent = istZugang
        ? "Zugang buchen"
        : "Entnahme buchen";

    $("buchungsButton").classList.toggle(
        "rot",
        !istZugang
    );

    $("suchStatus").textContent = "";
}


// FORMULAR VERARBEITEN

$("buchung").addEventListener("submit", async event => {

    event.preventDefault();

    const artikel = {
        name: $("name").value.trim(),
        barcode: $("barcode").value.trim(),
        menge: Number($("menge").value),
        einheit: $("einheit").value,
        mhd: $("mhd").value,
        typ: modus
    };

    const erfolgreich = await buchen(artikel);

    if (erfolgreich) {
        $("buchung").reset();
    }
});


// EINDEUTIGE PRODUKT-ID ERZEUGEN

async function produktId(artikel) {

    const text = JSON.stringify([
        artikel.name.trim().toLowerCase(),
        artikel.einheit
    ]);

    const daten = new TextEncoder().encode(text);

    const hash = await crypto.subtle.digest(
        "SHA-256",
        daten
    );

    return Array.from(new Uint8Array(hash))
        .map(wert => wert.toString(16).padStart(2, "0"))
        .join("");
}


// ONLINE BUCHEN

function runden(zahl) {
    return Math.round(zahl * 1000000) / 1000000;
}

async function buchen(artikel, zielMhd = null) {

    if (!istOnline() || !auth.currentUser || beschaeftigt) {

        $("suchStatus").textContent =
            "Bitte auf die Datenbankverbindung warten.";

        return false;
    }

    artikel.menge = runden(artikel.menge);

    if (!artikel.name ||
        !Number.isFinite(artikel.menge) ||
        artikel.menge <= 0) {

        $("suchStatus").textContent =
            "Bitte Artikel und gültige Menge angeben.";

        return false;
    }

    beschaeftigt = true;

    const aktuelleSitzung = sitzung;
    const uid = auth.currentUser.uid;

    aktualisieren();

    $("suchStatus").textContent =
        "Buchung wird gespeichert ...";

    try {

        const id = await produktId(artikel);

        const produktRef = doc(db, "produkte", id);

        await runTransaction(db, async transaktion => {

            const dokument = await transaktion.get(
                produktRef
            );

            const bisher = dokument.exists()
                ? dokument.data()
                : {};

            const chargen = { ...(bisher.chargen || {}) };

            const teile = [];

            for (const menge of Object.values(chargen)) {

                if (typeof menge !== "number" ||
                    !Number.isFinite(menge) ||
                    menge < 0) {

                    throw new Error(
                        "Ungültige Bestandsdaten."
                    );
                }
            }

            // Lebensmittel einlagern

            if (artikel.typ === "Zugang") {

                const schluessel = artikel.mhd || "ohne";

                chargen[schluessel] = runden(
                    (chargen[schluessel] || 0)
                    + artikel.menge
                );

                teile.push({
                    menge: artikel.menge,
                    mhd: artikel.mhd || ""
                });

            } else {

                // Frühestes MHD zuerst entnehmen

                const schluesselListe = Object.keys(chargen)
                    .filter(key =>
                        chargen[key] > 0 &&
                        (zielMhd === null ||
                            key === (zielMhd || "ohne"))
                    )
                    .sort((a, b) =>
                        (a === "ohne" ? "9999" : a)
                            .localeCompare(
                                b === "ohne" ? "9999" : b
                            )
                    );

                const vorhanden = runden(
                    schluesselListe.reduce(
                        (summe, key) =>
                            summe + chargen[key], 0
                    )
                );

                if (vorhanden < artikel.menge) {

                    throw new Error(
                        "Nicht genug Bestand. Verfügbar: "
                        + mengeFormatieren(vorhanden)
                        + " " + artikel.einheit
                    );
                }

                let rest = artikel.menge;

                for (const key of schluesselListe) {

                    if (rest <= 0) break;

                    const teil = Math.min(
                        rest, chargen[key]
                    );

                    chargen[key] = runden(
                        chargen[key] - teil
                    );

                    teile.push({
                        menge: teil,
                        mhd: key === "ohne" ? "" : key
                    });

                    rest = runden(rest - teil);
                }
            }

            // Leere Chargen entfernen

            for (const key of Object.keys(chargen)) {

                if (chargen[key] <= 0) {
                    delete chargen[key];
                }
            }

            const gesamt = runden(
                Object.values(chargen).reduce(
                    (summe, menge) => summe + menge, 0
                )
            );

            const name = bisher.name || artikel.name;

            const barcode =
                artikel.barcode || bisher.barcode || "";

            // Gemeinsamen Bestand speichern

            transaktion.set(produktRef, {
                name: name,
                barcode: barcode,
                einheit: artikel.einheit,
                menge: gesamt,
                chargen: chargen,
                aktualisiert: serverTimestamp()
            });

            // Buchungsjournal gleichzeitig aktualisieren

            for (const teil of teile) {

                const journalRef = doc(
                    collection(db, "journal")
                );

                transaktion.set(journalRef, {
                    name: name,
                    barcode: barcode,
                    menge: teil.menge,
                    einheit: artikel.einheit,
                    mhd: teil.mhd,
                    typ: artikel.typ,
                    zeit: serverTimestamp(),
                    uid: uid
                });
            }
        });

        if (aktuelleSitzung !== sitzung) return false;

        $("suchStatus").textContent =
            "✅ " + artikel.typ + " erfolgreich gebucht.";

        return true;

    } catch (fehler) {

        console.error(fehler);

        if (aktuelleSitzung !== sitzung) return false;

        $("suchStatus").textContent =
            fehler.message.startsWith("Nicht genug Bestand")
                ? "❌ " + fehler.message
                : "❌ Buchung fehlgeschlagen. Verbindung und Zugriff prüfen.";

        return false;

    } finally {

        if (aktuelleSitzung === sitzung) {
            beschaeftigt = false;
            aktualisieren();
        }
    }
}


// DATUM UND MENGE FORMATIEREN

function datumFormatieren(datum) {

    return datum
        ? datum.split("-").reverse().join(".")
        : "–";
}

function mengeFormatieren(menge) {

    return Number(menge).toLocaleString("de-DE", {
        maximumFractionDigits: 3
    });
}

function zeitFormatieren(zeit) {

    if (!zeit) return "Wird gespeichert ...";

    const datum = typeof zeit.toDate === "function"
        ? zeit.toDate()
        : new Date(zeit);

    return datum.toLocaleString("de-DE");
}


// BESTAND ANZEIGEN

function bestandAnzeigen() {

    const bestand = $("bestand");

    bestand.replaceChildren();

    const liste = produkte.filter(
        produkt => produkt.menge > 0
    );

    if (liste.length === 0) {

        bestand.textContent =
            "Dein Kühlschrank ist leer.";

        return;
    }

    for (const produkt of liste) {

        for (const [key, menge] of Object.entries(
            produkt.chargen || {}
        )) {

            if (menge <= 0) continue;

            const mhd = key === "ohne" ? "" : key;

            const artikel = {
                name: produkt.name,
                einheit: produkt.einheit,
                barcode: produkt.barcode || "",
                menge: menge,
                mhd: mhd
            };

            const zeile = document.createElement("div");

            zeile.className = "artikel";

            // MHD-Warnungen

            if (mhd) {

                const heute = new Date();
                heute.setHours(0, 0, 0, 0);

                const ablauf = new Date(mhd + "T00:00:00");

                const bald = new Date(heute);
                bald.setDate(bald.getDate() + 3);

                if (ablauf < heute) {
                    zeile.classList.add("abgelaufen");
                } else if (ablauf <= bald) {
                    zeile.classList.add("warnung");
                }
            }

            const info = document.createElement("span");

            info.textContent =
                artikel.name + " – "
                + mengeFormatieren(menge)
                + " " + artikel.einheit
                + (mhd
                    ? " | MHD: " + datumFormatieren(mhd)
                    : "");

            const minus = document.createElement("button");

            minus.textContent = "−";

            minus.disabled = !istOnline() || beschaeftigt;

            minus.onclick = () => buchen({
                ...artikel,
                menge: Math.min(1, menge),
                typ: "Entnahme"
            }, mhd);

            const plus = document.createElement("button");

            plus.textContent = "+";

            plus.disabled = !istOnline() || beschaeftigt;

            plus.onclick = () => buchen({
                ...artikel,
                menge: 1,
                typ: "Zugang"
            });

            zeile.append(info, minus, plus);

            bestand.appendChild(zeile);
        }
    }
}


// PRODUKTSUCHE

$("produktSuche").addEventListener(
    "click", produktSuchen
);

async function produktSuchen() {

    const barcode = $("barcode").value.trim();

    const aktuelleSitzung = sitzung;

    if (!barcode) {

        $("suchStatus").textContent =
            "Bitte Barcode eingeben.";

        return;
    }

    // Bereits bekannte Produkte in der Cloud suchen

    const bekannt = produkte.find(
        produkt => produkt.barcode === barcode
    ) || journal.find(
        eintrag => eintrag.barcode === barcode
    );

    if (bekannt) {

        $("name").value = bekannt.name;
        $("einheit").value = bekannt.einheit;

        $("suchStatus").textContent =
            "✅ Bekanntes Produkt gefunden.";

        return;
    }

    $("suchStatus").textContent =
        "Produkt wird gesucht ...";

    try {

        const antwort = await fetch(
            "https://world.openfoodfacts.org/api/v2/product/"
            + encodeURIComponent(barcode)
            + "?fields=product_name,brands"
        );

        if (aktuelleSitzung !== sitzung ||
            $("barcode").value.trim() !== barcode) return;

        if (antwort.status === 404) {

            $("suchStatus").textContent =
                "Produkt unbekannt. Bitte Namen eingeben.";

            return;
        }

        if (!antwort.ok) {
            throw new Error("Produktsuche fehlgeschlagen.");
        }

        const daten = await antwort.json();

        if (aktuelleSitzung !== sitzung ||
            $("barcode").value.trim() !== barcode) return;

        if (daten.status === 1 &&
            daten.product?.product_name) {

            $("name").value = daten.product.product_name;

            $("suchStatus").textContent =
                "✅ Gefunden: " + daten.product.product_name;

        } else {

            $("suchStatus").textContent =
                "Produkt unbekannt. Bitte Namen eingeben.";
        }

    } catch (fehler) {

        if (aktuelleSitzung !== sitzung) return;

        $("suchStatus").textContent =
            "Online-Produktsuche nicht verfügbar.";
    }
}


// BARCODE-SCANNER

$("scannerStart").addEventListener(
    "click", scannerStarten
);

$("scannerStop").addEventListener(
    "click", () => scannerStoppen()
);

async function scannerStarten() {

    if (scanner || !freigeschaltet) return;

    if (typeof window.Html5Qrcode === "undefined") {

        $("suchStatus").textContent =
            "Scanner konnte nicht geladen werden.";

        return;
    }

    barcodeErkannt = false;

    $("reader").hidden = false;
    $("scannerStart").disabled = true;

    $("suchStatus").textContent =
        "Kamera wird gestartet ...";

    try {

        const formate = window.Html5QrcodeSupportedFormats;

        scanner = new window.Html5Qrcode("reader", {

            formatsToSupport: [
                formate.EAN_13,
                formate.EAN_8,
                formate.UPC_A,
                formate.UPC_E,
                formate.CODE_128
            ]
        });

        const aktuellerScanner = scanner;

        await aktuellerScanner.start(

            { facingMode: "environment" },
            { fps: 10 },

            async barcode => {

                if (barcodeErkannt || !freigeschaltet ||
                    scanner !== aktuellerScanner) return;

                barcodeErkannt = true;

                $("barcode").value = barcode;

                await scannerStoppen();

                if (freigeschaltet) {
                    await produktSuchen();
                }
            },

            () => {}
        );

        if (scanner === aktuellerScanner &&
            !barcodeErkannt && freigeschaltet) {

            $("scannerStop").hidden = false;

            $("suchStatus").textContent =
                "Barcode vor die Kamera halten.";

        } else {

            try {
                await aktuellerScanner.stop();
                aktuellerScanner.clear();
            } catch (fehler) {
                // Scanner wurde bereits geschlossen
            }
        }

    } catch (fehler) {

        await scannerStoppen(false);

        $("suchStatus").textContent =
            "Kamera nicht verfügbar. Zugriff prüfen.";
    }
}

async function scannerStoppen(zeigeMeldung = true) {

    barcodeErkannt = true;

    const alterScanner = scanner;

    scanner = null;

    if (alterScanner) {

        try {
            await alterScanner.stop();
        } catch (fehler) {}

        try {
            alterScanner.clear();
        } catch (fehler) {}
    }

    $("reader").hidden = true;
    $("scannerStop").hidden = true;
    $("scannerStart").disabled = false;

    if (zeigeMeldung) {

        $("suchStatus").textContent =
            "Scanner geschlossen.";
    }
}


// GEMEINSAMES BUCHUNGSJOURNAL

function journalAnzeigen() {

    const tabelle = $("journalTabelle");

    tabelle.replaceChildren();

    $("journalAnzahl").textContent = journal.length;

    $("csvExport").disabled = journal.length === 0;

    if (journal.length === 0) {

        const zeile = document.createElement("tr");

        const zelle = document.createElement("td");

        zelle.colSpan = 6;
        zelle.textContent = "Noch keine Buchungen vorhanden.";

        zeile.appendChild(zelle);
        tabelle.appendChild(zeile);

        return;
    }

    for (const eintrag of journal) {

        const zeile = document.createElement("tr");

        const werte = [
            zeitFormatieren(eintrag.zeit),
            eintrag.typ,
            eintrag.name,
            mengeFormatieren(eintrag.menge)
                + " " + eintrag.einheit,
            datumFormatieren(eintrag.mhd),
            eintrag.barcode || "–"
        ];

        werte.forEach((wert, index) => {

            const zelle = document.createElement("td");

            zelle.textContent = wert;

            if (index === 1) {

                zelle.className =
                    eintrag.typ === "Zugang"
                        ? "journal-zugang"
                        : "journal-entnahme";
            }

            zeile.appendChild(zelle);
        });

        tabelle.appendChild(zeile);
    }
}


// CSV-EXPORT

$("csvExport").addEventListener("click", () => {

    csvExportieren(
        [...journal].reverse(),
        "kuehlschrank_journal"
    );
});

function csvExportieren(daten, dateiname) {

    function csvFeld(wert) {

        let text = String(wert ?? "");

        if (/^\s*[=+\-@]/.test(text)) {
            text = "'" + text;
        }

        return '"' + text.replace(/"/g, '""') + '"';
    }

    const zeilen = [[
        "Zeitpunkt",
        "Buchung",
        "Artikel",
        "Menge",
        "Einheit",
        "MHD",
        "Barcode"
    ]];

    for (const eintrag of daten) {

        zeilen.push([
            zeitFormatieren(eintrag.zeit),
            eintrag.typ,
            eintrag.name,
            String(runden(Number(eintrag.menge)))
                .replace(".", ","),
            eintrag.einheit,
            eintrag.mhd
                ? datumFormatieren(eintrag.mhd)
                : "",
            eintrag.barcode || ""
        ]);
    }

    const csv = zeilen
        .map(zeile => zeile.map(csvFeld).join(";"))
        .join("\r\n");

    const datei = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(datei);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        dateiname + "_"
        + new Date().toISOString().slice(0, 10)
        + ".csv";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// ALTE LOKALE BUCHUNGEN SICHERN

let lokaleDaten = [];

try {

    const alt = JSON.parse(
        localStorage.getItem("kuehlschrank") || "[]"
    );

    if (Array.isArray(alt)) {
        lokaleDaten = alt;
    }

} catch (fehler) {
    console.error(fehler);
}

$("lokaleSicherung").hidden = lokaleDaten.length === 0;

$("lokaleSicherung").addEventListener("click", () => {

    csvExportieren(
        lokaleDaten,
        "kuehlschrank_lokale_sicherung"
    );
});
