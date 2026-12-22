
const { app, BrowserWindow } = require("electron");
const path = require("path");

/* ============================================================
   PERFORMANS (PC / Electron) — ekran kartı zayıf / olmayan PC'ler için
   ------------------------------------------------------------
   • GPU kara listesi yok sayılır (entegre GPU'larda WebGL hızlanır)
   • GPU rasterizasyonu + zero-copy açılır (2D kare Üretimi/Frame Gen hızlı çalışır)
   • Pencere arka planda kalınca kare döngüsü kısılmaz
   • Donanım hızlandırmalı 2D canvas (Frame Gen harmanlama katmanı için)
   ============================================================ */
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("enable-accelerated-2d-canvas");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");

function createWindow() {
    const win = new BrowserWindow({
        width: 1600,
        height: 900,
        minWidth: 1000,
        minHeight: 650,
        title: "Açık Deniz",
        backgroundColor: "#071521",
        autoHideMenuBar: true,
        show: false,
        icon: path.join(__dirname, "../build/icon.ico"),
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false
        }
    });

    // Pencere hazır olunca göster → beyaz/boş ekran beklemesi olmaz (daha hızlı açılış)
    win.once("ready-to-show", () => win.show());

    win.loadFile(path.join(__dirname, "../index.html"));
}

app.whenReady().then(() => {
    createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});
