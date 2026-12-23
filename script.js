// KÜHLSCHRANK – FAMILIE HAPPEL
// VERSION 2.3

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
let stamm = [];

let modus = "Zugang";
let scannerVorgang = null;
let scannerNummer = 0;

let freigeschaltet = false;
let produkteOnline = false;
let journalOnline = false;
let stammOnline = false;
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


// MITGLIEDSCHAFT PRÜFEN

onAuthStateChanged(auth, async benutzer => {
    const aktuelleSitzung = ++sitzung;

    abonnements.forEach(beenden => beenden());
    abonnements = [];

    freigeschaltet = false;
    produkteOnline = false;
    journalOnline = false;
    stammOnline = false;
    beschaeftigt = false;

    produkte = [];
    journal = [];
    stamm = [];

    $("appBereich").hidden = true;
    $("loginBereich").hidden = false;

    $("bestand").replaceChildren();
    $("journalTabelle").replaceChildren();
    $("suchStatus").textContent = "";

    buchungZuruecksetzen();

    $("stammForm").reset();
    $("stammEinheit").disabled = false;
    $("stammStatus").textContent = "";

    stammAuswahlAktualisieren();

    $("bestandSuche").value = "";
    $("kategorieFilter").value = "";
    $("bestandAnzahl").textContent = "";

    $("produktVorschau").hidden = true;
    $("produktVorschau").replaceChildren();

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


// LIVE-DATENBANK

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

    const stammAbo = onSnapshot(
        collection(db, "artikelstamm"),
        { includeMetadataChanges: true },

        snapshot => {
            if (aktuelleSitzung !== sitzung) return;

            stamm = snapshot.docs.map(d => ({
                id: d.id,
                ...d.data()
            }));

            stammOnline = !snapshot.metadata.fromCache;

            aktualisieren();
        },

        fehler => datenbankFehler(fehler, aktuelleSitzung)
    );

    abonnements.push(stammAbo);
}


// VERBINDUNGSSTATUS

function istOnline() {
    return freigeschaltet &&
        produkteOnline &&
        journalOnline &&
        stammOnline;
}

function aktualisieren() {
    const online = istOnline();

    $("syncStatus").textContent = online
        ? "🟢 Live mit der Familien-Datenbank verbunden"
        : "🔵 Verbindung wird hergestellt / Offline";

    $("syncStatus").classList.toggle("online", online);

    $("buchungsButton").disabled =
        !online || beschaeftigt;

    $("stammSpeichern").disabled =
        !online || beschaeftigt;

    stammAuswahlAktualisieren();
    bestandAnzeigen();
}

function datenbankFehler(fehler, aktuelleSitzung) {
    if (aktuelleSitzung !== sitzung) return;

    console.error(fehler);

    produkteOnline = false;
    journalOnline = false;
    stammOnline = false;

    aktualisieren();

    if (fehler.code === "permission-denied") {
        abonnements.forEach(beenden => beenden());
        abonnements = [];

        freigeschaltet = false;
        produkte = [];
        journal = [];
        stamm = [];

        stammAuswahlAktualisieren();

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

    $("buchungsButton").classList.toggle("rot", !istZugang);

    $("suchStatus").textContent = "";
}


// FORMULAR VERARBEITEN

$("buchung").addEventListener("submit", async event => {
    event.preventDefault();

    const artikel = {
        id: $("artikelAuswahl").value,
        kategorie: $("artikelKategorie").value,
        name: $("name").value.trim(),
        barcode: $("barcode").value.trim(),
        menge: Number($("menge").value),
        einheit: $("einheit").value,
        mhd: $("mhd").value,
        typ: modus
    };

    const erfolgreich = await buchen(artikel);

    if (erfolgreich) {
        buchungZuruecksetzen();
        formularVorschau();
        scanMeldung("");
    }
});


// PRODUKT-ID ERZEUGEN

async function produktId(artikel) {
    const text = JSON.stringify([
        artikel.name.trim().toLowerCase(),
        artikel.einheit
    ]);

    const daten = new TextEncoder().encode(text);

    const hash = await crypto.subtle.digest(
        "SHA-256", daten
    );

    return Array.from(new Uint8Array(hash))
        .map(wert => wert.toString(16).padStart(2, "0"))
        .join("");
}


// ARTIKELSTAMM – VERSION 2.3

function artikelListe() {
    const liste = new Map(
        produkte.map(p => [p.id, p])
    );

    for (const a of stamm) {
        liste.set(a.id, a);
    }

    return [...liste.values()].sort(
        (a, b) => a.name.localeCompare(b.name, "de")
    );
}

function normName(name) {
    return name.trim().toLowerCase();
}

function gleicherArtikel(a, b) {
    return normName(a.name) === normName(b.name) &&
        a.einheit === b.einheit &&
        (!a.barcode || !b.barcode || a.barcode === b.barcode);
}

async function artikelIdErmitteln(a) {
    if (a.id) return a.id;

    const treffer = artikelListe().filter(p =>
        normName(p.name) === normName(a.name) &&
        p.einheit === a.einheit
    );

    if (artikelListe().some(p =>
        a.barcode &&
        p.barcode === a.barcode &&
        p.einheit === a.einheit &&
        !gleicherArtikel(p, a)
    )) {
        throw new Error(
            "Artikelkonflikt. Der Barcode gehört bereits zu einem Artikel. "
            + "Bitte diesen auswählen."
        );
    }

    if (
        treffer.length > 1 ||
        (treffer.length === 1 && !gleicherArtikel(treffer[0], a))
    ) {
        throw new Error(
            "Artikelkonflikt. Bitte wähle den Artikel gezielt aus "
            + "oder verwende einen eindeutigen Namen."
        );
    }

    return treffer[0]?.id || await produktId(a);
}

function kategorieErmitteln(name, daten, id) {
    return kategorien.find(k => k.id === id) ||
        kategorieFinden(name, daten);
}


// ARTIKELAUSWAHL AKTUALISIEREN

function stammAuswahlAktualisieren() {
    const liste = artikelListe();

    for (const id of ["artikelAuswahl", "stammAuswahl"]) {
        const feld = $(id);
        const auswahl = feld.value;

        feld.replaceChildren(
            new Option(
                id === "artikelAuswahl"
                    ? "Artikel manuell eingeben"
                    : "Neuen Artikel anlegen",
                ""
            )
        );

        for (const a of liste) {
            feld.add(
                new Option(
                    a.name + " (" + a.einheit + ")" +
                    (a.barcode ? " · " + a.barcode : ""),
                    a.id
                )
            );
        }

        if (liste.some(a => a.id === auswahl)) {
            feld.value = auswahl;
        }
    }

    $("stammAnzahl").textContent = liste.length;

    if ($("artikelAuswahl").value) {
        artikelAuswaehlen($("artikelAuswahl").value);
    }
}

function artikelAuswaehlen(id) {
    const a = artikelListe().find(p => p.id === id);

    $("artikelAuswahl").value = a ? id : "";

    $("name").readOnly = !!a;
    $("einheit").disabled = !!a;
    $("artikelKategorie").disabled = !!a;

    if (a) {
        $("name").value = a.name;
        $("barcode").value = a.barcode || "";
        $("einheit").value = a.einheit;
        $("artikelKategorie").value = a.kategorie || "";

    } else {
        $("artikelKategorie").value = "";
    }

    formularVorschau();
}

function buchungZuruecksetzen() {
    $("buchung").reset();
    artikelAuswaehlen("");
}

$("artikelAuswahl").addEventListener("change", () => {
    if (!$("artikelAuswahl").value) {
        buchungZuruecksetzen();
        return;
    }

    artikelAuswaehlen($("artikelAuswahl").value);

    $("suchStatus").textContent = "";

    produktInfoLaden($("barcode").value, true);
});

$("barcode").addEventListener("input", () => {
    if ($("artikelAuswahl").value) {
        artikelAuswaehlen("");
        $("name").value = "";
        formularVorschau();
    }
});

$("artikelKategorie").addEventListener(
    "change", formularVorschau
);


// ARTIKELSTAMM BEARBEITEN

function stammEditorLaden() {
    const id = $("stammAuswahl").value;

    const a = artikelListe().find(p => p.id === id);

    $("stammName").value = a?.name || "";
    $("stammBarcode").value = a?.barcode || "";
    $("stammEinheit").value = a?.einheit || "Stk";
    $("stammEinheit").disabled = !!a;
    $("stammKategorie").value = a?.kategorie || "";
    $("stammStatus").textContent = "";
}

$("stammAuswahl").addEventListener(
    "change", stammEditorLaden
);

$("stammForm").addEventListener("submit", async event => {
    event.preventDefault();

    if (!istOnline() || beschaeftigt) return;

    const id = $("stammAuswahl").value;

    const a = {
        name: $("stammName").value.trim(),
        barcode: $("stammBarcode").value.trim(),
        einheit: $("stammEinheit").value,
        kategorie: $("stammKategorie").value
    };

    if (!a.name) {
        $("stammStatus").textContent =
            "Bitte Artikelnamen eingeben.";

        return;
    }

    if (artikelListe().some(p =>
        p.id !== id &&
        p.einheit === a.einheit &&
        (
            normName(p.name) === normName(a.name) ||
            (a.barcode && p.barcode === a.barcode)
        )
    )) {
        $("stammStatus").textContent =
            "Ein Artikel mit diesem Namen oder Barcode "
            + "und dieser Einheit existiert bereits.";

        return;
    }

    const aktuelleSitzung = sitzung;

    beschaeftigt = true;
    aktualisieren();

    $("stammStatus").textContent =
        "Artikel wird gespeichert ...";

    try {
        const ziel = id || await produktId(a);

        if (aktuelleSitzung !== sitzung) return;

        const ref = doc(db, "artikelstamm", ziel);

        await runTransaction(db, async tx => {
            if (aktuelleSitzung !== sitzung) {
                throw new Error("Sitzung beendet.");
            }

            const alt = await tx.get(ref);

            const bestand = await tx.get(
                doc(db, "produkte", ziel)
            );

            const basis = alt.exists()
                ? alt.data()
                : bestand.exists()
                    ? bestand.data()
                    : null;

            if (
                (!id && basis) ||
                (id && (!basis || basis.einheit !== a.einheit))
            ) {
                throw new Error(
                    "Artikelkonflikt. Bitte vorhandenen Artikel "
                    + "auswählen oder anderen Namen vergeben."
                );
            }

            tx.set(ref, {
                ...a,
                aktualisiert: serverTimestamp()
            });
        });

        if (aktuelleSitzung !== sitzung) return;

        $("stammForm").reset();

        stammEditorLaden();

        if ($("artikelAuswahl").value === ziel) {
            artikelAuswaehlen(ziel);
        }

        $("stammStatus").textContent =
            "✅ Artikel gespeichert. Mengen und Journal bleiben unverändert.";

    } catch (fehler) {
        console.error(fehler);

        if (aktuelleSitzung === sitzung) {
            $("stammStatus").textContent =
                fehler.message.startsWith("Artikelkonflikt")
                    ? fehler.message
                    : "Speichern fehlgeschlagen. "
                      + "Verbindung und Zugriffsregeln prüfen.";
        }

    } finally {
        if (aktuelleSitzung === sitzung) {
            beschaeftigt = false;
            aktualisieren();
        }
    }
});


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
        const id = await artikelIdErmitteln(artikel);

        if (aktuelleSitzung !== sitzung) return false;

        const produktRef = doc(db, "produkte", id);
        const stammRef = doc(db, "artikelstamm", id);

        await runTransaction(db, async transaktion => {
            if (aktuelleSitzung !== sitzung) {
                throw new Error("Sitzung beendet.");
            }

            const dokument = await transaktion.get(produktRef);
            const stammDok = await transaktion.get(stammRef);

            const bisher = dokument.exists()
                ? dokument.data()
                : {};

            const stammdaten = stammDok.exists()
                ? stammDok.data()
                : null;

            const basis = stammdaten ||
                (dokument.exists() ? bisher : null);

            if (
                basis &&
                (
                    basis.einheit !== artikel.einheit ||
                    (!artikel.id && !gleicherArtikel(basis, artikel))
                )
            ) {
                throw new Error(
                    "Artikelkonflikt. Bitte Artikel aus dem Artikelstamm wählen."
                );
            }

            const meta = stammdaten || {
                name: basis?.name || artikel.name,
                barcode: basis?.barcode || artikel.barcode || "",
                einheit: artikel.einheit,
                kategorie: artikel.kategorie || ""
            };

            const chargen = { ...(bisher.chargen || {}) };
            const teile = [];

            for (const menge of Object.values(chargen)) {
                if (typeof menge !== "number" ||
                    !Number.isFinite(menge) ||
                    menge < 0) {

                    throw new Error("Ungültige Bestandsdaten.");
                }
            }

            // Lebensmittel einlagern

            if (artikel.typ === "Zugang") {
                const schluessel = artikel.mhd || "ohne";

                chargen[schluessel] = runden(
                    (chargen[schluessel] || 0) + artikel.menge
                );

                teile.push({
                    menge: artikel.menge,
                    mhd: artikel.mhd || ""
                });

            } else {

                // Frühestes Mindesthaltbarkeitsdatum zuerst

                const schluesselListe = Object.keys(chargen)
                    .filter(key =>
                        chargen[key] > 0 &&
                        (
                            zielMhd === null ||
                            key === (zielMhd || "ohne")
                        )
                    )
                    .sort((a, b) =>
                        (a === "ohne" ? "9999" : a)
                            .localeCompare(
                                b === "ohne" ? "9999" : b
                            )
                    );

                const vorhanden = runden(
                    schluesselListe.reduce(
                        (summe, key) => summe + chargen[key], 0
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

                    const teil = Math.min(rest, chargen[key]);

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

            const name = meta.name;
            const barcode = meta.barcode;

            // Neuen Artikel im Artikelstamm speichern

            if (!stammDok.exists()) {
                transaktion.set(stammRef, {
                    ...meta,
                    aktualisiert: serverTimestamp()
                });
            }

            // Bestand speichern

            transaktion.set(produktRef, {
                name: name,
                barcode: barcode,
                einheit: artikel.einheit,
                menge: gesamt,
                chargen: chargen,
                aktualisiert: serverTimestamp()
            });

            // Journal schreiben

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
            (
                fehler.message.startsWith("Nicht genug Bestand") ||
                fehler.message.startsWith("Artikelkonflikt")
            )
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


// PRODUKTBILDER UND KATEGORIEN

const kategorien = [
    {
        id: "obst",
        titel: "Obst & Gemüse",
        icon: "🥦",
        tags: [
            "fruits", "vegetables", "fresh-fruits",
            "fresh-vegetables",
            "fruits-and-vegetables-based-foods"
        ],
        muster: /apfel|äpfel|banane|tomat|gurke|kartoffel|karotte|möhre|paprika|salat|zwiebel|brokkoli|obst|gemüse|beeren|orange|zitrone|avocado/i
    },
    {
        id: "milch",
        titel: "Milchprodukte & Eier",
        icon: "🥛",
        tags: [
            "dairies", "milks", "cheeses",
            "yogurts", "eggs", "butters", "creams"
        ],
        muster: /milch|joghurt|jogurt|käse|quark|sahne|butter|skyr|eier|kefir|frischkäse/i
    },
    {
        id: "fleisch",
        titel: "Fleisch & Fisch",
        icon: "🥩",
        tags: [
            "meats", "fishes", "seafood",
            "sausages", "hams", "poultries"
        ],
        muster: /fleisch|wurst|schinken|hähnchen|huhn|lachs|thunfisch|fisch|salami|hackfleisch|steak/i
    },
    {
        id: "getraenke",
        titel: "Getränke",
        icon: "🧃",
        tags: [
            "beverages", "waters", "fruit-juices",
            "soft-drinks", "coffees", "teas"
        ],
        muster: /saft|wasser|cola|limonade|getränk|kaffee|tee|bier|wein|eistee/i
    },
    {
        id: "brot",
        titel: "Brot & Backwaren",
        icon: "🍞",
        tags: [
            "breads", "baguettes",
            "bread-rolls", "viennoiseries"
        ],
        muster: /brot|brötchen|toast|baguette|croissant|brezel|bagel/i
    },
    {
        id: "aufstrich",
        titel: "Aufstriche & Saucen",
        icon: "🥫",
        tags: [
            "spreads", "sweet-spreads",
            "chocolate-spreads", "jams", "sauces",
            "mustards", "ketchups", "mayonnaises"
        ],
        muster: /nutella|aufstrich|marmelade|konfitüre|senf|ketchup|mayonnaise|sauce|soße|pesto|honig/i
    },
    {
        id: "snacks",
        titel: "Süßes & Snacks",
        icon: "🍫",
        tags: [
            "snacks", "sweet-snacks", "salty-snacks",
            "chocolates", "biscuits-and-cakes",
            "ice-creams", "nuts"
        ],
        muster: /schokolade|keks|chips|snack|nuss|nüss|gummibär|bonbon|praline|kuchen|milchschnitte|speiseeis/i
    },
    {
        id: "vorraete",
        titel: "Vorräte & Grundzutaten",
        icon: "🍚",
        tags: [
            "pastas", "rices", "flours", "canned-foods",
            "vegetable-oils", "spices", "sugars", "legumes"
        ],
        muster: /nudel|pasta|reis|mehl|zucker|öl|gewürz|konserve|linse|haferflocken|müsli|salz/i
    },
    {
        id: "fertig",
        titel: "Tiefkühl & Fertiggerichte",
        icon: "🍕",
        tags: [
            "meals", "pizzas",
            "frozen-foods", "soups"
        ],
        muster: /pizza|tiefkühl|fertiggericht|lasagne|suppe|auflauf|eintopf/i
    },
    {
        id: "sonstiges",
        titel: "Sonstiges",
        icon: "📦",
        tags: [],
        muster: /$a/
    }
];

const kategorieReihenfolge = [
    "aufstrich",
    "fertig",
    "snacks",
    "getraenke",
    "brot",
    "milch",
    "fleisch",
    "vorraete",
    "obst"
];


// PASSENDE KATEGORIE ERMITTELN

function kategorieFinden(name, daten) {
    const tags = Array.isArray(daten?.tags)
        ? daten.tags
        : [];

    for (const id of kategorieReihenfolge) {
        const kat = kategorien.find(k => k.id === id);

        if (kat.tags.some(tag =>
            tags.includes("en:" + tag)
        )) {
            return kat;
        }
    }

    for (const id of kategorieReihenfolge) {
        const kat = kategorien.find(k => k.id === id);

        if (kat.muster.test(name || "")) {
            return kat;
        }
    }

    return kategorien[kategorien.length - 1];
}


// SICHERE BILDADRESSEN

function sichereBildUrl(wert) {
    try {
        const url = new URL(wert);

        return url.protocol === "https:" &&
            [
                "images.openfoodfacts.org",
                "static.openfoodfacts.org"
            ].includes(url.hostname)
                ? url.href
                : "";

    } catch (fehler) {
        return "";
    }
}


// PRODUKTINFORMATIONEN ZWISCHENSPEICHERN

const infoCache = new Map();

const infoKey = "kuehlschrank_produktinfos_v22";

try {
    const alt = JSON.parse(
        localStorage.getItem(infoKey) || "[]"
    );

    if (Array.isArray(alt)) {
        for (const [code, daten] of alt.slice(-250)) {
            if (daten && daten.bis > Date.now()) {
                infoCache.set(code, daten);
            }
        }
    }

} catch (fehler) {}

function cacheSpeichern(code, daten) {
    infoCache.delete(code);
    infoCache.set(code, daten);

    try {
        localStorage.setItem(
            infoKey,
            JSON.stringify([...infoCache].slice(-250))
        );

    } catch (fehler) {}
}

function infoAusCache(code) {
    const daten = infoCache.get(code);

    return daten && daten.bis > Date.now()
        ? daten
        : null;
}

function gueltigerBarcode(code) {
    return /^\d{8,14}$/.test(code || "");
}


// WARTESCHLANGE FÜR PRODUKTBILDER

const infoWarteschlange = [];
const infoOffen = new Map();

let infoLaeuft = false;
let letzteAbfrage = 0;
let infoPauseBis = 0;

function produktInfoLaden(code, prioritaet = false) {
    if (!freigeschaltet || !gueltigerBarcode(code)) {
        return Promise.resolve(null);
    }

    const cache = infoAusCache(code);

    if (cache &&
        !(prioritaet && cache.status === "fehler")) {

        return Promise.resolve(cache);
    }

    if (infoOffen.get(code)?.sitzung === sitzung) {
        const job = infoOffen.get(code);
        const index = infoWarteschlange.indexOf(job);

        if (prioritaet && index > 0) {
            infoWarteschlange.splice(index, 1);
            infoWarteschlange.unshift(job);
        }

        return job.promise;
    }

    let resolve;

    const promise = new Promise(r => {
        resolve = r;
    });

    const job = {
        code,
        promise,
        resolve,
        sitzung
    };

    infoOffen.set(code, job);

    if (prioritaet) {
        infoWarteschlange.unshift(job);

    } else {
        infoWarteschlange.push(job);
    }

    infoAbfragen();

    return promise;
}

async function infoAbfragen() {
    if (infoLaeuft) return;

    infoLaeuft = true;

    try {
        while (infoWarteschlange.length) {

            const pause = Math.max(
                0,
                letzteAbfrage + 1000 - Date.now(),
                infoPauseBis - Date.now()
            );

            if (pause) {
                await new Promise(
                    r => setTimeout(r, pause)
                );
            }

            const job = infoWarteschlange.shift();

            let daten = null;

            if (freigeschaltet &&
                job.sitzung === sitzung) {

                letzteAbfrage = Date.now();

                daten = await infoAbrufen(job.code);

                if (job.sitzung === sitzung &&
                    freigeschaltet) {

                    cacheSpeichern(job.code, daten);
                }
            }

            if (infoOffen.get(job.code) === job) {
                infoOffen.delete(job.code);
            }

            job.resolve(daten);

            if (freigeschaltet &&
                job.sitzung === sitzung) {

                bestandAnzeigen();
                formularVorschau();
            }
        }

    } finally {
        infoLaeuft = false;
    }
}


// OPEN FOOD FACTS ABFRAGEN

async function infoAbrufen(code) {
    const controller = new AbortController();

    const timer = setTimeout(
        () => controller.abort(), 9000
    );

    const jetzt = Date.now();

    try {
        const url =
            "https://world.openfoodfacts.org/api/v2/product/"
            + encodeURIComponent(code)
            + "?fields=product_name,product_name_de,categories_tags,image_front_small_url,image_small_url";

        const antwort = await fetch(url, {
            signal: controller.signal,
            credentials: "omit"
        });

        if (antwort.status === 429) {
            infoPauseBis = Date.now() + 60000;
        }

        if (antwort.status === 404) {
            return {
                status: "unbekannt",
                bis: jetzt + 86400000
            };
        }

        if (!antwort.ok) {
            throw new Error(
                "Produktsuche nicht verfügbar"
            );
        }

        const daten = await antwort.json();

        if (daten.status !== 1 || !daten.product) {
            return {
                status: "unbekannt",
                bis: jetzt + 86400000
            };
        }

        const p = daten.product;

        return {
            status: "ok",

            name: p.product_name_de ||
                p.product_name || "",

            bild: sichereBildUrl(
                p.image_front_small_url
            ) || sichereBildUrl(
                p.image_small_url
            ),

            tags: Array.isArray(p.categories_tags)
                ? p.categories_tags
                : [],

            bis: jetzt + 7 * 86400000
        };

    } catch (fehler) {
        return {
            status: "fehler",
            bis: jetzt + 300000
        };

    } finally {
        clearTimeout(timer);
    }
}


// PRODUKTBILD ODER ERSATZ-ICON ERSTELLEN

function bildErstellen(name, barcode, kat, daten) {
    const bild = sichereBildUrl(daten?.bild);

    const element = document.createElement(
        bild && gueltigerBarcode(barcode)
            ? "a"
            : "div"
    );

    element.className = "produktbild";
    element.textContent = kat.icon;

    if (bild && gueltigerBarcode(barcode)) {
        element.href =
            "https://world.openfoodfacts.org/product/"
            + encodeURIComponent(barcode);

        element.target = "_blank";
        element.rel = "noopener noreferrer";

        element.title =
            "Produktbild: Open Food Facts";

        element.setAttribute(
            "aria-label",
            name + " bei Open Food Facts"
        );

        const img = document.createElement("img");

        img.alt = "Produktfoto: " + name;
        img.loading = "lazy";
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";

        img.onerror = () => {
            element.textContent = kat.icon;
        };

        img.src = bild;

        element.replaceChildren(img);
    }

    return element;
}


// PRODUKTVORSCHAU

function formularVorschau() {
    const vorschau = $("produktVorschau");

    const name = $("name").value.trim();
    const barcode = $("barcode").value.trim();

    vorschau.replaceChildren();

    vorschau.hidden = !freigeschaltet || !name;

    if (vorschau.hidden) return;

    const daten = infoAusCache(barcode);

    const kat = kategorieErmitteln(
        name,
        daten,
        $("artikelKategorie").value
    );

    const info = document.createElement("div");
    info.className = "artikel-info";

    const titel = document.createElement("strong");
    titel.textContent = name;

    const text = document.createElement("small");
    text.textContent = kat.icon + " " + kat.titel;

    info.append(titel, text);

    vorschau.append(
        bildErstellen(name, barcode, kat, daten),
        info
    );
}

$("name").addEventListener(
    "input", formularVorschau
);

$("barcode").addEventListener(
    "input", formularVorschau
);

$("bestandSuche").addEventListener(
    "input", bestandAnzeigen
);

$("kategorieFilter").addEventListener(
    "change", bestandAnzeigen
);


// BESTAND MIT KATEGORIEN ANZEIGEN

function bestandAnzeigen() {
    const bestand = $("bestand");

    bestand.replaceChildren();

    if (!freigeschaltet) return;

    const suche = $("bestandSuche").value
        .trim()
        .toLocaleLowerCase("de");

    const filter = $("kategorieFilter").value;

    const liste = produkte.filter(
        p => p.menge > 0
    );

    const gruppen = new Map();

    let angezeigt = 0;

    for (const alt of liste) {
        const produkt = {
            ...alt,
            ...(stamm.find(a => a.id === alt.id) || {})
        };

        const barcode = produkt.barcode || "";

        const daten = infoAusCache(barcode);

        if (!daten &&
            infoOffen.get(barcode)?.sitzung !== sitzung &&
            gueltigerBarcode(barcode)) {

            produktInfoLaden(barcode);
        }

        const kat = kategorieErmitteln(
            produkt.name,
            daten,
            produkt.kategorie
        );

        if (filter && kat.id !== filter) continue;

        if (suche &&
            !produkt.name.toLocaleLowerCase("de")
                .includes(suche) &&
            !barcode.includes(suche)) continue;

        angezeigt++;

        if (!gruppen.has(kat.id)) {
            gruppen.set(kat.id, []);
        }

        gruppen.get(kat.id).push({
            produkt,
            daten,
            kat
        });
    }

    $("bestandAnzahl").textContent =
        angezeigt + " von " + liste.length + " Artikeln";

    if (!liste.length) {
        bestand.textContent =
            "Dein Kühlschrank ist leer.";

        return;
    }

    if (!angezeigt) {
        bestand.textContent =
            "Keine passenden Artikel gefunden.";

        return;
    }

    for (const kat of kategorien) {
        const gruppe = gruppen.get(kat.id);

        if (!gruppe) continue;

        const titel = document.createElement("h3");

        titel.className = "kategorie-titel";
        titel.textContent = kat.icon + " " + kat.titel;

        bestand.appendChild(titel);

        gruppe.sort(
            (a, b) => a.produkt.name.localeCompare(
                b.produkt.name, "de"
            )
        );

        for (const { produkt, daten } of gruppe) {
            const chargen = Object.entries(
                produkt.chargen || {}
            ).sort(
                (a, b) =>
                    (a[0] === "ohne" ? "9999" : a[0])
                        .localeCompare(
                            b[0] === "ohne" ? "9999" : b[0]
                        )
            );

            for (const [key, menge] of chargen) {
                if (menge <= 0) continue;

                const mhd = key === "ohne" ? "" : key;

                const artikel = {
                    id: produkt.id,
                    kategorie: produkt.kategorie || "",
                    name: produkt.name,
                    einheit: produkt.einheit,
                    barcode: produkt.barcode || "",
                    menge,
                    mhd
                };

                const zeile = document.createElement("div");

                zeile.className = "artikel";

                // MHD-Warnungen

                if (mhd) {
                    const heute = new Date();
                    heute.setHours(0, 0, 0, 0);

                    const ablauf = new Date(
                        mhd + "T00:00:00"
                    );

                    const bald = new Date(heute);
                    bald.setDate(bald.getDate() + 3);

                    if (ablauf < heute) {
                        zeile.classList.add("abgelaufen");

                    } else if (ablauf <= bald) {
                        zeile.classList.add("warnung");
                    }
                }

                const info = document.createElement("div");
                info.className = "artikel-info";

                const name = document.createElement("strong");
                name.textContent = artikel.name;

                const details = document.createElement("small");

                details.textContent =
                    mengeFormatieren(menge)
                    + " " + artikel.einheit
                    + (mhd
                        ? " | MHD: " + datumFormatieren(mhd)
                        : "");

                info.append(name, details);

                // ENTNAHME

                const minus = document.createElement("button");

                minus.textContent = "−";

                minus.setAttribute(
                    "aria-label",
                    artikel.name + " entnehmen"
                );

                minus.disabled =
                    !istOnline() || beschaeftigt;

                minus.onclick = () => buchen({
                    ...artikel,
                    menge: Math.min(1, menge),
                    typ: "Entnahme"
                }, mhd);

                // ZUGANG

                const plus = document.createElement("button");

                plus.textContent = "+";

                plus.setAttribute(
                    "aria-label",
                    artikel.name + " hinzufügen"
                );

                plus.disabled =
                    !istOnline() || beschaeftigt;

                plus.onclick = () => buchen({
                    ...artikel,
                    menge: 1,
                    typ: "Zugang"
                });

                zeile.append(
                    bildErstellen(
                        artikel.name,
                        artikel.barcode,
                        kat,
                        daten
                    ),
                    info,
                    minus,
                    plus
                );

                bestand.appendChild(zeile);
            }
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

    // Zuerst im gemeinsamen Artikelstamm suchen

    const treffer = artikelListe().filter(
        a => a.barcode === barcode
    );

    if (treffer.length === 1) {
        artikelAuswaehlen(treffer[0].id);

        $("suchStatus").textContent =
            "✅ Artikel im Artikelstamm gefunden.";

        produktInfoLaden(barcode, true);

        return;
    }

    if (treffer.length > 1) {
        $("suchStatus").textContent =
            "Mehrere Artikel mit diesem Barcode. "
            + "Bitte oben aus dem Artikelstamm auswählen.";

        return;
    }

    // Danach im bisherigen Journal suchen

    const bekannt = journal.find(
        e => e.barcode === barcode
    );

    if (bekannt) {
        $("name").value = bekannt.name;
        $("einheit").value = bekannt.einheit;

        $("suchStatus").textContent =
            "✅ Bekanntes Produkt gefunden.";

        formularVorschau();

        produktInfoLaden(barcode, true);

        return;
    }

    // Anschließend Open Food Facts durchsuchen

    if (!gueltigerBarcode(barcode)) {
        $("suchStatus").textContent =
            "Barcode unbekannt. Bitte Artikelnamen eingeben.";

        return;
    }

    $("suchStatus").textContent =
        "Produkt wird gesucht ...";

    const daten = await produktInfoLaden(
        barcode, true
    );

    if (aktuelleSitzung !== sitzung ||
        !freigeschaltet ||
        $("barcode").value.trim() !== barcode) return;

    if (daten?.status === "ok" && daten.name) {
        $("name").value = daten.name;

        $("suchStatus").textContent =
            "✅ Gefunden: " + daten.name;

    } else if (daten?.status === "fehler") {

        $("suchStatus").textContent =
            "Online-Produktsuche nicht verfügbar.";

    } else {
        $("suchStatus").textContent =
            "Produkt unbekannt. Bitte Namen eingeben.";
    }

    formularVorschau();
}


// BARCODE-SCANNER

$("scannerStart").addEventListener(
    "click", scannerStarten
);

$("scannerStop").addEventListener(
    "click", () => scannerStoppen()
);

$("scannerLicht").addEventListener(
    "click", scannerLichtSchalten
);

$("barcodeFoto").addEventListener("click", () => {
    if (!scannerVorgang && freigeschaltet) {
        $("fotoKamera").click();
    }
});

$("barcodeBild").addEventListener("click", () => {
    if (!scannerVorgang && freigeschaltet) {
        $("fotoDatei").click();
    }
});

for (const id of ["fotoKamera", "fotoDatei"]) {
    $(id).addEventListener("change", event => {
        const datei = event.target.files?.[0];

        event.target.value = "";

        if (datei) barcodeAusFoto(datei);
    });
}

function scanMeldung(text) {
    $("scanStatus").textContent = text;
}

function scannerVerfuegbar() {
    if (!freigeschaltet || scannerVorgang) {
        return false;
    }

    if (!window.Html5Qrcode ||
        !window.Html5QrcodeSupportedFormats) {

        scanMeldung(
            "Scanner-Bibliothek nicht geladen. "
            + "Bitte Seite neu laden oder Barcode eingeben."
        );

        return false;
    }

    return true;
}

function scannerOberflaeche() {
    const vorgang = scannerVorgang;

    for (const id of [
        "scannerStart",
        "barcodeFoto",
        "barcodeBild"
    ]) {
        $(id).disabled = !!vorgang;
    }

    $("scannerBedienung").hidden = !vorgang;
    $("reader").hidden = !vorgang;

    $("scannerTipp").hidden =
        !vorgang ||
        vorgang.art !== "kamera" ||
        vorgang.beendet;

    $("scannerStop").disabled =
        !!vorgang?.beendet;

    $("scannerStop").textContent =
        vorgang?.art === "foto"
            ? "Foto-Scan abbrechen"
            : "Scanner schließen";

    $("scannerLicht").hidden =
        !vorgang ||
        !vorgang.lichtMoeglich ||
        vorgang.beendet;

    $("scannerLicht").disabled =
        !!vorgang?.lichtBeschaeftigt;

    $("scannerLicht").setAttribute(
        "aria-pressed",
        String(!!vorgang?.lichtAn)
    );

    $("scannerLicht").textContent =
        vorgang?.lichtAn
            ? "🔦 Licht ausschalten"
            : "🔦 Licht einschalten";
}

function scannerAnlegen(art) {
    const formate =
        window.Html5QrcodeSupportedFormats;

    const vorgang = {
        art,
        nummer: ++scannerNummer,
        sitzung,

        instanz: new window.Html5Qrcode("reader", {
            formatsToSupport: [
                formate.EAN_13,
                formate.EAN_8,
                formate.UPC_A,
                formate.UPC_E,
                formate.CODE_128
            ],

            useBarCodeDetectorIfSupported: true,
            verbose: false
        }),

        beendet: false,
        erkannt: false,
        kameraLaeuft: false,
        lichtMoeglich: false,
        lichtAn: false,
        lichtBeschaeftigt: false,
        bereit: null,
        aufraeumen: null
    };

    scannerVorgang = vorgang;

    scannerOberflaeche();

    return vorgang;
}

function scannerGueltig(vorgang) {
    return scannerVorgang === vorgang &&
        !vorgang.beendet &&
        freigeschaltet &&
        vorgang.sitzung === sitzung;
}

function scanRahmen(breite, hoehe) {
    return {
        width: Math.min(
            breite,
            Math.max(50, Math.floor(breite * 0.92))
        ),

        height: Math.min(
            hoehe,
            Math.max(50, Math.floor(hoehe * 0.50))
        )
    };
}


// LIVE-KAMERA STARTEN

async function scannerStarten() {
    if (!scannerVerfuegbar()) return;

    if (!window.isSecureContext ||
        !navigator.mediaDevices?.getUserMedia) {

        scanMeldung(
            "Live-Kamera benötigt HTTPS oder localhost. "
            + "Bitte Foto-Scan oder Nummerneingabe verwenden."
        );

        return;
    }

    let vorgang;

    try {
        vorgang = scannerAnlegen("kamera");

        scanMeldung("Kamera wird gestartet ...");

        vorgang.bereit =
            Promise.resolve().then(async () => {

                if (!scannerGueltig(vorgang)) return;

                await vorgang.instanz.start(
                    { facingMode: "environment" },
                    {
                        fps: 15,
                        qrbox: scanRahmen,

                        videoConstraints: {
                            facingMode: {
                                ideal: "environment"
                            },
                            width: { ideal: 1280 },
                            height: { ideal: 720 }
                        }
                    },

                    barcode => {
                        barcodeUebernehmen(vorgang, barcode);
                    },

                    () => {}
                );

                vorgang.kameraLaeuft = true;
            });

        await vorgang.bereit;

        if (!scannerGueltig(vorgang) ||
            vorgang.erkannt) return;

        try {
            const caps =
                vorgang.instanz.getRunningTrackCapabilities();

            vorgang.lichtMoeglich =
                caps.torch === true ||
                (Array.isArray(caps.torch) &&
                    caps.torch.includes(true));

        } catch (fehler) {
            vorgang.lichtMoeglich = false;
        }

        scannerOberflaeche();

        scanMeldung("Barcode in den Rahmen halten.");

    } catch (fehler) {
        console.warn("Kamerastart:", fehler);

        if (vorgang && !scannerGueltig(vorgang)) return;

        const aktuelleSitzung = sitzung;
        const nummer = scannerNummer;

        await scannerStoppen(false);

        if (aktuelleSitzung !== sitzung ||
            nummer !== scannerNummer) return;

        if (freigeschaltet) {
            scanMeldung(
                "Kamera konnte nicht gestartet werden. "
                + "Bitte Kamerazugriff prüfen oder Barcode fotografieren."
            );
        }
    }
}


// TASCHENLAMPE

async function scannerLichtSchalten() {
    const vorgang = scannerVorgang;

    if (!vorgang ||
        !scannerGueltig(vorgang) ||
        !vorgang.kameraLaeuft ||
        !vorgang.lichtMoeglich ||
        vorgang.lichtBeschaeftigt) return;

    const neuesLicht = !vorgang.lichtAn;

    vorgang.lichtBeschaeftigt = true;

    scannerOberflaeche();

    try {
        await vorgang.instanz.applyVideoConstraints({
            advanced: [{ torch: neuesLicht }]
        });

        if (!scannerGueltig(vorgang)) return;

        let wirklichAn = neuesLicht;

        try {
            const settings =
                vorgang.instanz.getRunningTrackSettings();

            if (typeof settings.torch === "boolean") {
                wirklichAn = settings.torch;
            }

        } catch (fehler) {}

        vorgang.lichtAn = wirklichAn;

        if (wirklichAn !== neuesLicht) {
            scanMeldung(
                "Licht lässt sich auf diesem Gerät nicht umschalten."
            );

        } else {
            scanMeldung("Barcode in den Rahmen halten.");
        }

    } catch (fehler) {
        if (scannerGueltig(vorgang)) {
            scanMeldung(
                "Taschenlampe wird von dieser Kamera nicht unterstützt."
            );

            vorgang.lichtMoeglich = false;
        }

    } finally {
        vorgang.lichtBeschaeftigt = false;

        if (scannerGueltig(vorgang)) {
            scannerOberflaeche();
        }
    }
}


// SCANNER SCHLIESSEN

async function scannerStoppen(zeigeMeldung = true) {
    const vorgang = scannerVorgang;
    const aktuelleSitzung = sitzung;
    const nummer = scannerNummer;

    if (vorgang) {
        vorgang.beendet = true;

        scannerOberflaeche();

        if (!vorgang.aufraeumen) {
            vorgang.aufraeumen = (async () => {
                try {
                    await vorgang.bereit;

                } catch (fehler) {}

                const tracks = Array.from(
                    $("reader").querySelectorAll("video")
                ).flatMap(
                    video => video.srcObject?.getTracks?.() || []
                );

                if (vorgang.kameraLaeuft) {
                    try {
                        await vorgang.instanz.stop();

                    } catch (fehler) {}
                }

                for (const track of tracks) {
                    try {
                        track.stop();

                    } catch (fehler) {}
                }

                try {
                    vorgang.instanz.clear();

                } catch (fehler) {}

                if (scannerVorgang === vorgang) {
                    $("reader").replaceChildren();

                    scannerVorgang = null;

                    scannerOberflaeche();
                }
            })();
        }

        await vorgang.aufraeumen;

    } else {
        scannerOberflaeche();
    }

    if (aktuelleSitzung !== sitzung ||
        nummer !== scannerNummer ||
        scannerVorgang) return;

    if (zeigeMeldung && freigeschaltet) {
        scanMeldung("Scanner geschlossen.");

    } else {
        scanMeldung("");
    }
}


// ERKANNTEN BARCODE ÜBERNEHMEN

async function barcodeUebernehmen(vorgang, wert) {
    if (!scannerGueltig(vorgang) ||
        vorgang.erkannt) return;

    const barcode = String(wert || "").trim();

    if (!barcode) return;

    vorgang.erkannt = true;

    await scannerStoppen(false);

    if (vorgang.sitzung !== sitzung ||
        !freigeschaltet ||
        scannerVorgang ||
        vorgang.nummer !== scannerNummer) return;

    artikelAuswaehlen("");

    if ($("barcode").value.trim() !== barcode) {
        $("name").value = "";
    }

    $("barcode").value = barcode;

    scanMeldung(
        "✅ Barcode erkannt: " + barcode
    );

    await produktSuchen();
}


// BARCODE AUS FOTO ERKENNEN

async function barcodeAusFoto(datei) {
    if (!scannerVerfuegbar()) return;

    let vorgang;

    try {
        vorgang = scannerAnlegen("foto");

        scanMeldung(
            "Foto wird nach einem Barcode durchsucht ..."
        );

        vorgang.bereit =
            Promise.resolve().then(async () => {
                if (!scannerGueltig(vorgang)) return "";

                try {
                    return await vorgang.instanz.scanFile(
                        datei, false
                    );

                } catch (fehler) {
                    if (!scannerGueltig(vorgang)) return "";

                    scanMeldung(
                        "Zweiter Versuch mit Bildausschnitt ..."
                    );

                    const ausschnitt =
                        await fotoAusschnitt(datei);

                    if (!scannerGueltig(vorgang)) return "";

                    return vorgang.instanz.scanFile(
                        ausschnitt, false
                    );
                }
            });

        const barcode = await vorgang.bereit;

        if (scannerGueltig(vorgang) && barcode) {
            await barcodeUebernehmen(vorgang, barcode);

        } else if (scannerGueltig(vorgang)) {
            throw new Error("Kein Barcode erkannt.");
        }

    } catch (fehler) {
        console.warn("Foto-Scan:", fehler);

        if (vorgang && !scannerGueltig(vorgang)) return;

        const aktuelleSitzung = sitzung;
        const nummer = scannerNummer;

        await scannerStoppen(false);

        if (aktuelleSitzung !== sitzung ||
            nummer !== scannerNummer) return;

        if (freigeschaltet) {
            scanMeldung(
                "Kein Barcode erkennbar. Bitte ein scharfes Foto "
                + "mit vollständigem Strichcode machen, ein JPEG/PNG "
                + "auswählen oder Nummer eingeben."
            );
        }
    }
}


// FOTO-AUSSCHNITT VERARBEITEN

async function fotoAusschnitt(datei) {
    const url = URL.createObjectURL(datei);

    try {
        const bild = await new Promise((resolve, reject) => {
            const img = new Image();

            img.onload = () => resolve(img);

            img.onerror = () => reject(
                new Error("Bildformat nicht lesbar.")
            );

            img.src = url;
        });

        const w = Math.max(
            1, Math.floor(bild.naturalWidth * 0.9)
        );

        const h = Math.max(
            1, Math.floor(bild.naturalHeight * 0.65)
        );

        const x = Math.floor(
            (bild.naturalWidth - w) / 2
        );

        const y = Math.floor(
            (bild.naturalHeight - h) / 2
        );

        const faktor = Math.min(
            1, 2000 / Math.max(w, h)
        );

        const canvas = document.createElement("canvas");

        canvas.width = Math.max(
            1, Math.round(w * faktor)
        );

        canvas.height = Math.max(
            1, Math.round(h * faktor)
        );

        const ctx = canvas.getContext("2d");

        if (!ctx) {
            throw new Error(
                "Bildverarbeitung nicht verfügbar."
            );
        }

        ctx.fillStyle = "#fff";

        ctx.fillRect(
            0, 0, canvas.width, canvas.height
        );

        ctx.drawImage(
            bild,
            x, y, w, h,
            0, 0,
            canvas.width,
            canvas.height
        );

        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(wert => {
                if (wert) {
                    resolve(wert);

                } else {
                    reject(new Error(
                        "Bildausschnitt nicht lesbar."
                    ));
                }

            }, "image/png");
        });

        return new File(
            [blob],
            "barcode-ausschnitt.png",
            { type: "image/png" }
        );

    } finally {
        URL.revokeObjectURL(url);
    }
}


// KAMERA BEIM VERLASSEN FREIGEBEN

window.addEventListener("pagehide", () => {
    for (const video of $("reader").querySelectorAll("video")) {
        for (const track of video.srcObject?.getTracks?.() || []) {
            track.stop();
        }
    }

    scannerStoppen(false);
});


// BUCHUNGSJOURNAL

function journalAnzeigen() {
    const tabelle = $("journalTabelle");

    tabelle.replaceChildren();

    $("journalAnzahl").textContent = journal.length;

    $("csvExport").disabled =
        journal.length === 0;

    if (journal.length === 0) {
        const zeile = document.createElement("tr");

        const zelle = document.createElement("td");

        zelle.colSpan = 6;

        zelle.textContent =
            "Noch keine Buchungen vorhanden.";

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

    setTimeout(
        () => URL.revokeObjectURL(url), 1000
    );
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

$("lokaleSicherung").hidden =
    lokaleDaten.length === 0;

$("lokaleSicherung").addEventListener("click", () => {
    csvExportieren(
        lokaleDaten,
        "kuehlschrank_lokale_sicherung"
    );
});