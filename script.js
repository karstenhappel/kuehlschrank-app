
// Gespeicherte Buchungen laden
let journal = JSON.parse(
    localStorage.getItem("kuehlschrank") || "[]"
);

const formular = document.getElementById("buchung");
const bestand = document.getElementById("bestand");
const status = document.getElementById("suchStatus");

let scanner = null;
let barcodeErkannt = false;

// Neue Artikel hinzufügen
formular.addEventListener("submit", function (event) {
    event.preventDefault();

    const artikel = {
        name: document.getElementById("name").value.trim(),
        barcode: document.getElementById("barcode").value.trim(),
        menge: Number(document.getElementById("menge").value),
        einheit: document.getElementById("einheit").value,
        mhd: document.getElementById("mhd").value,
        typ: "Zugang",
        zeit: new Date().toISOString()
    };

    if (!artikel.name || artikel.menge <= 0) return;

    buchen(artikel);

    formular.reset();

    status.textContent = "✅ Artikel wurde hinzugefügt.";
});

// Buchung speichern
function buchen(artikel) {
    journal.push(artikel);

    localStorage.setItem(
        "kuehlschrank",
        JSON.stringify(journal)
    );

    anzeigen();
}

// Bestand berechnen
function bestandBerechnen() {
    const liste = {};

    for (const artikel of journal) {
        const key = artikel.name.toLowerCase()
            + "|" + artikel.einheit
            + "|" + artikel.mhd;

        if (!liste[key]) {
            liste[key] = { ...artikel, menge: 0 };
        }

        if (artikel.typ === "Zugang") {
            liste[key].menge += artikel.menge;
        } else {
            liste[key].menge -= artikel.menge;
        }
    }

    return Object.values(liste)
        .filter(artikel => artikel.menge > 0.000001);
}

// Bestand anzeigen
function anzeigen() {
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

            const ablauf = new Date(artikel.mhd + "T00:00:00");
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
            `${Number(artikel.menge.toFixed(3))} ${artikel.einheit}` +
            (artikel.mhd ? ` | MHD: ${artikel.mhd}` : "");

        // Entnahme
        const minus = document.createElement("button");
        minus.textContent = "−";

        minus.onclick = function () {
            buchen({
                ...artikel,
                menge: Math.min(1, artikel.menge),
                typ: "Entnahme",
                zeit: new Date().toISOString()
            });
        };

        // Zugang
        const plus = document.createElement("button");
        plus.textContent = "+";

        plus.onclick = function () {
            buchen({
                ...artikel,
                menge: 1,
                typ: "Zugang",
                zeit: new Date().toISOString()
            });
        };

        zeile.append(info, minus, plus);
        bestand.appendChild(zeile);
    }
}

// Produktsuche
document.getElementById("produktSuche")
    .addEventListener("click", produktSuchen);

async function produktSuchen() {
    const barcode = document
        .getElementById("barcode").value.trim();

    if (!barcode) {
        status.textContent = "Bitte Barcode eingeben.";
        return;
    }

    // Bereits bekannte Produkte
    const bekannt = [...journal].reverse().find(
        artikel => artikel.barcode === barcode
    );

    if (bekannt) {
        document.getElementById("name").value = bekannt.name;
        document.getElementById("einheit").value = bekannt.einheit;

        status.textContent = "✅ Bekanntes Produkt gefunden.";
        return;
    }

    status.textContent = "Produkt wird gesucht ...";

    try {
        const antwort = await fetch(
            "https://world.openfoodfacts.org/api/v2/product/"
            + encodeURIComponent(barcode)
            + "?fields=product_name,brands"
        );

        if (antwort.status === 404) {
            status.textContent =
                "Produkt unbekannt. Bitte Namen eingeben.";
            return;
        }

        if (!antwort.ok) {
            throw new Error("Online-Suche fehlgeschlagen.");
        }

        const daten = await antwort.json();

        if (daten.status === 1 && daten.product?.product_name) {
            const produkt = daten.product;

            document.getElementById("name").value =
                produkt.product_name;

            status.textContent =
                "✅ Gefunden: " + produkt.product_name;
        } else {
            status.textContent =
                "Produkt unbekannt. Bitte Namen eingeben.";
        }

    } catch (fehler) {
        status.textContent = "Online-Suche nicht verfügbar.";
    }
}

// Kamera-Scanner
const startButton = document.getElementById("scannerStart");
const stopButton = document.getElementById("scannerStop");
const reader = document.getElementById("reader");

startButton.addEventListener("click", scannerStarten);
stopButton.addEventListener("click", scannerStoppen);

async function scannerStarten() {
    if (scanner) return;

    if (typeof Html5Qrcode === "undefined") {
        status.textContent = "Scanner konnte nicht geladen werden.";
        return;
    }

    barcodeErkannt = false;
    reader.hidden = false;
    startButton.disabled = true;

    status.textContent = "Kamera wird gestartet ...";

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

                document.getElementById("barcode").value = barcode;

                await scannerStoppen();
                await produktSuchen();
            },
            function () {}
        );

        if (scanner) {
            stopButton.hidden = false;
            status.textContent = "Barcode vor die Kamera halten.";
        }

    } catch (fehler) {
        await scannerStoppen();

        status.textContent =
            "Kamera nicht verfügbar. Bitte Kamerazugriff prüfen.";
    }
}

// Kamera ausschalten
async function scannerStoppen() {
    barcodeErkannt = true;

    if (scanner) {
        try {
            await scanner.stop();
            scanner.clear();
        } catch (fehler) {
            console.error(fehler);
        }

        scanner = null;
    }

    reader.hidden = true;
    stopButton.hidden = true;
    startButton.disabled = false;
    status.textContent = "Scanner geschlossen.";
}

// Beim Öffnen den Bestand laden
anzeigen();
