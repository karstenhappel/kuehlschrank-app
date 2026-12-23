
// GESPEICHERTE BUCHUNGEN LADEN

let journal = JSON.parse(
    localStorage.getItem("kuehlschrank") || "[]"
);

const $ = id => document.getElementById(id);

const formular = $("buchung");
const bestand = $("bestand");
const meldung = $("suchStatus");

let modus = "Zugang";
let scanner = null;
let barcodeErkannt = false;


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

    $("buchungsButton").textContent =
        istZugang ? "Zugang buchen" : "Entnahme buchen";

    $("buchungsButton").classList.toggle("rot", !istZugang);

    meldung.textContent = "";
}


// FORMULAR VERARBEITEN

formular.addEventListener("submit", function (event) {
    event.preventDefault();

    const artikel = {
        name: $("name").value.trim(),
        barcode: $("barcode").value.trim(),
        menge: Number($("menge").value),
        einheit: $("einheit").value,
        mhd: $("mhd").value,
        typ: modus,
        zeit: new Date().toISOString()
    };

    if (!artikel.name || !Number.isFinite(artikel.menge)
        || artikel.menge <= 0) {

        meldung.textContent =
            "Bitte Artikel und Menge angeben.";

        return;
    }

    let erfolgreich;

    if (modus === "Zugang") {
        erfolgreich = buchen([artikel]);
    } else {
        erfolgreich = entnehmen(artikel);
    }

    if (erfolgreich) {
        formular.reset();

        meldung.textContent =
            "✅ " + modus + " erfolgreich gebucht.";
    }
});


// BUCHUNGEN SPEICHERN

function buchen(buchungen) {
    const neuesJournal = [...journal, ...buchungen];

    try {
        localStorage.setItem(
            "kuehlschrank",
            JSON.stringify(neuesJournal)
        );

    } catch (fehler) {
        meldung.textContent = "Speichern fehlgeschlagen.";
        return false;
    }

    journal = neuesJournal;

    anzeigen();

    return true;
}


// BESTAND BERECHNEN

function bestandBerechnen() {
    const liste = {};

    for (const artikel of journal) {

        const key = JSON.stringify([
            artikel.name.toLowerCase(),
            artikel.einheit,
            artikel.mhd || ""
        ]);

        if (!liste[key]) {
            liste[key] = { ...artikel, menge: 0 };
        }

        if (artikel.typ === "Zugang") {
            liste[key].menge += artikel.menge;
        } else {
            liste[key].menge -= artikel.menge;
        }

        if (artikel.barcode) {
            liste[key].barcode = artikel.barcode;
        }
    }

    return Object.values(liste)
        .filter(artikel => artikel.menge > 0.000001);
}


// ENTNAHME NACH MINDESTHALTBARKEIT

function entnehmen(artikel) {

    const chargen = bestandBerechnen()
        .filter(eintrag =>
            eintrag.name.toLowerCase() ===
                artikel.name.toLowerCase()
            && eintrag.einheit === artikel.einheit
        )
        .sort((a, b) =>
            (a.mhd || "9999").localeCompare(b.mhd || "9999")
        );

    const vorhanden = chargen.reduce(
        (summe, charge) => summe + charge.menge, 0
    );

    if (vorhanden + 0.000001 < artikel.menge) {

        meldung.textContent =
            "❌ Nicht genug Bestand. Verfügbar: "
            + mengeFormatieren(vorhanden)
            + " " + artikel.einheit;

        return false;
    }

    let rest = artikel.menge;
    const buchungen = [];

    for (const charge of chargen) {

        if (rest <= 0.000001) break;

        const teilmenge = Math.min(rest, charge.menge);

        buchungen.push({
            ...charge,
            barcode: artikel.barcode || charge.barcode || "",
            menge: teilmenge,
            typ: "Entnahme",
            zeit: new Date().toISOString()
        });

        rest -= teilmenge;
    }

    return buchen(buchungen);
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


// BESTAND ANZEIGEN

function anzeigen() {

    journalAnzeigen();

    bestand.replaceChildren();

    const liste = bestandBerechnen();

    if (liste.length === 0) {
        bestand.textContent = "Dein Kühlschrank ist leer.";
        return;
    }

    for (const artikel of liste) {

        const zeile = document.createElement("div");
        zeile.className = "artikel";

        // Mindesthaltbarkeit prüfen

        if (artikel.mhd) {

            const heute = new Date();
            heute.setHours(0, 0, 0, 0);

            const ablauf = new Date(
                artikel.mhd + "T00:00:00"
            );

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
            `${artikel.name} – ` +
            `${mengeFormatieren(artikel.menge)} ${artikel.einheit}` +
            (artikel.mhd
                ? ` | MHD: ${datumFormatieren(artikel.mhd)}`
                : "");

        // Schnell-Entnahme

        const minus = document.createElement("button");
        minus.textContent = "−";

        minus.onclick = function () {

            buchen([{
                ...artikel,
                menge: Math.min(1, artikel.menge),
                typ: "Entnahme",
                zeit: new Date().toISOString()
            }]);
        };

        // Schnell-Zugang

        const plus = document.createElement("button");
        plus.textContent = "+";

        plus.onclick = function () {

            buchen([{
                ...artikel,
                menge: 1,
                typ: "Zugang",
                zeit: new Date().toISOString()
            }]);
        };

        zeile.append(info, minus, plus);
        bestand.appendChild(zeile);
    }
}


// AUTOMATISCHE PRODUKTSUCHE

$("produktSuche").addEventListener(
    "click", produktSuchen
);

async function produktSuchen() {

    const barcode = $("barcode").value.trim();

    if (!barcode) {
        meldung.textContent = "Bitte Barcode eingeben.";
        return;
    }

    // Bekannte Produkte zuerst lokal suchen

    const bekannt = [...journal].reverse().find(
        artikel => artikel.barcode === barcode
    );

    if (bekannt) {

        $("name").value = bekannt.name;
        $("einheit").value = bekannt.einheit;

        meldung.textContent =
            "✅ Bekanntes Produkt gefunden.";

        return;
    }

    meldung.textContent = "Produkt wird gesucht ...";

    try {

        const antwort = await fetch(
            "https://world.openfoodfacts.org/api/v2/product/"
            + encodeURIComponent(barcode)
            + "?fields=product_name,brands"
        );

        if (antwort.status === 404) {
            meldung.textContent = "Produkt unbekannt.";
            return;
        }

        if (!antwort.ok) {
            throw new Error("Online-Suche fehlgeschlagen.");
        }

        const daten = await antwort.json();

        if ($("barcode").value.trim() !== barcode) return;

        if (daten.status === 1 && daten.product?.product_name) {

            $("name").value = daten.product.product_name;

            meldung.textContent =
                "✅ Gefunden: " + daten.product.product_name;

        } else {

            meldung.textContent =
                "Produkt unbekannt. Bitte Namen eingeben.";
        }

    } catch (fehler) {

        meldung.textContent =
            "Online-Suche nicht verfügbar.";
    }
}


// BARCODE-SCANNER

const startButton = $("scannerStart");
const stopButton = $("scannerStop");
const reader = $("reader");

startButton.addEventListener("click", scannerStarten);
stopButton.addEventListener("click", scannerStoppen);

async function scannerStarten() {

    if (scanner) return;

    if (typeof Html5Qrcode === "undefined") {

        meldung.textContent =
            "Scanner konnte nicht geladen werden.";

        return;
    }

    barcodeErkannt = false;
    reader.hidden = false;
    startButton.disabled = true;

    meldung.textContent = "Kamera wird gestartet ...";

    try {

        scanner = new Html5Qrcode("reader", {

            formatsToSupport: [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.UPC_E,
                Html5QrcodeSupportedFormats.CODE_128
            ]
        });

        await scanner.start(

            { facingMode: "environment" },
            { fps: 10 },

            async function (barcode) {

                if (barcodeErkannt) return;

                barcodeErkannt = true;

                $("barcode").value = barcode;

                await scannerStoppen();
                await produktSuchen();
            },

            function () {}
        );

        if (scanner && !barcodeErkannt) {

            stopButton.hidden = false;

            meldung.textContent =
                "Barcode vor die Kamera halten.";
        }

    } catch (fehler) {

        await scannerStoppen();

        meldung.textContent =
            "Kamera nicht verfügbar. Bitte Zugriff prüfen.";
    }
}


// KAMERA AUSSCHALTEN

async function scannerStoppen() {

    barcodeErkannt = true;

    if (scanner) {

        try {
            await scanner.stop();
        } catch (fehler) {
            console.error(fehler);
        }

        try {
            scanner.clear();
        } catch (fehler) {
            console.error(fehler);
        }

        scanner = null;
    }

    reader.hidden = true;
    stopButton.hidden = true;
    startButton.disabled = false;

    meldung.textContent = "Scanner geschlossen.";
}


// BUCHUNGSJOURNAL ANZEIGEN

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

    // Neueste Buchungen zuerst anzeigen

    for (const eintrag of [...journal].reverse()) {

        const zeile = document.createElement("tr");

        const werte = [
            new Date(eintrag.zeit).toLocaleString("de-DE"),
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


// CSV-EXPORT FÜR EXCEL

$("csvExport").addEventListener("click", csvExportieren);

function csvExportieren() {

    // Sonderzeichen und CSV-Formeln sicher behandeln

    function csvFeld(wert) {

        let text = String(wert ?? "");

        if (/^\s*[=+\-@]/.test(text)) {
            text = "'" + text;
        }

        return '"' + text.replace(/"/g, '""') + '"';
    }

    const zeilen = [
        [
            "Zeitpunkt",
            "Buchung",
            "Artikel",
            "Menge",
            "Einheit",
            "MHD",
            "Barcode"
        ]
    ];

    for (const eintrag of journal) {

        zeilen.push([
            new Date(eintrag.zeit).toLocaleString("de-DE"),
            eintrag.typ,
            eintrag.name,
            String(Number(eintrag.menge.toFixed(6)))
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

    // UTF-8-Kennung für deutsche Umlaute in Excel

    const datei = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(datei);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        "kuehlschrank_journal_"
        + new Date().toISOString().slice(0, 10)
        + ".csv";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// APP STARTEN

modusWaehlen("Zugang");
anzeigen();
