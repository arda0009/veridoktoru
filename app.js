/**
 * VeriDoktoru Standalone Studio — RFC-4180 CSV parser, Interactive Data Surgery,
 * Canvas Histogram/IQR + Pearson Correlation Heatmap, and Auto Scikit-learn Generator.
 */

const PRESETS = {
  ecommerce: `urun_id,kategori,fiyat_tl,indirim_orani,puan,stok_durumu
101,Telefon,42999,12,4.8,Var
102,Telefon,41500,,4.7,Var
102,Telefon,41500,,4.7,Var
103,Kulaklik,8499,5,4.9,Var
104,Kulaklik,8250,0,,Tukendi
105,Laptop,64900,15,4.6,Var
106,Laptop,245000,2,4.1,Var
107,Tablet,18900,8,4.5,Var
108,Tablet,,10,4.3,Tukendi
109,Telefon,44200,9,4.9,Var`,
  student: `ogrenci_id,devamsizlik_gun,calisma_saati,vize_notu,final_notu,basari
1,2,14,82,88,Gecti
2,12,3,41,45,Kaldi
3,0,18,91,95,Gecti
4,5,9,67,72,Gecti
5,15,,35,38,Kaldi
6,1,16,88,90,Gecti
7,8,6,54,50,Kaldi
8,3,12,76,,Gecti
9,26,2,28,31,Kaldi`,
  clinic: `hasta_id,yas,vki,kan_basinci,glukoz,diyabet_riski
101,45,27.4,122,108,0
102,52,31.2,138,154,1
103,33,23.1,114,89,0
104,61,,146,182,1
105,29,21.8,110,,0
106,49,54.8,142,210,1
107,38,25.5,120,96,0
108,58,33.0,150,176,1`,
};

const undoStack = [];
let activeChart = "hist";

function parseCSV(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const firstLine = text.split(/\r?\n/)[0] || "";
  const sep = firstLine.includes(";") && !firstLine.includes(",") ? ";" : firstLine.includes("\t") ? "\t" : ",";

  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      row.push(cur.trim());
      cur = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c !== "")) rows.push(row);

  if (rows.length < 2) return null;
  const headers = rows[0].map((h, i) => h || `sutun_${i + 1}`);
  const data = rows.slice(1).map((r) => headers.map((_, i) => (r[i] !== undefined ? r[i] : "")));
  return { headers, rows: data, sep };
}

function toCSVString(headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}

function isMissingVal(v) {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "" || s === "nan" || s === "null" || s === "none";
}

function analyze(parsed) {
  const { headers, rows } = parsed;
  const rowCount = rows.length;
  const dupSet = new Set();
  let duplicates = 0;
  rows.forEach((r) => {
    const k = r.join("\u0001");
    if (dupSet.has(k)) duplicates++;
    else dupSet.add(k);
  });

  const cols = headers.map((name, ci) => {
    const vals = rows.map((r) => r[ci]);
    const missing = vals.filter(isMissingVal).length;
    const nonEmpty = vals.filter((v) => !isMissingVal(v));
    const nums = nonEmpty.map((v) => Number(String(v).replace(",", "."))).filter((n) => !Number.isNaN(n));
    const isNumeric = nonEmpty.length > 0 && nums.length === nonEmpty.length;

    let stats = { unique: new Set(nonEmpty).size };
    if (isNumeric && nums.length) {
      const sorted = [...nums].sort((a, b) => a - b);
      const min = sorted[0];
      const max = sorted[sorted.length - 1];
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const median = sorted.length % 2 === 1
        ? sorted[(sorted.length - 1) >> 1]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqr = q3 - q1;
      const lo = q1 - 1.5 * iqr;
      const hi = q3 + 1.5 * iqr;
      const outliers = nums.filter((n) => n < lo || n > hi).length;
      stats = { min, max, mean, median, q1, q3, lo, hi, outliers, nums, unique: new Set(nums).size };
    }
    return { index: ci, name, isNumeric, missing, missingPct: Math.round((missing / rowCount) * 100), nonEmpty, stats };
  });

  const totalCells = rowCount * headers.length;
  const totalMissing = cols.reduce((a, c) => a + c.missing, 0);
  const totalOutliers = cols.reduce((a, c) => a + (c.isNumeric ? c.stats.outliers : 0), 0);
  const healthScore = Math.max(0, Math.round(100 - (totalMissing / Math.max(1, totalCells)) * 120 - duplicates * 4 - totalOutliers * 3));

  const targetGuess = headers[headers.length - 1];
  const targetCol = cols[cols.length - 1];
  const isReg = targetCol?.isNumeric && targetCol.stats.unique > 5;
  const numCols = cols.filter((c) => c.isNumeric && c.name !== targetGuess).map((c) => c.name);
  const catCols = cols.filter((c) => !c.isNumeric && c.name !== targetGuess).map((c) => c.name);

  const pyCode = `import pandas as pd
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.ensemble import ${isReg ? "RandomForestRegressor" : "RandomForestClassifier"}

df = pd.read_csv("temiz_veri.csv").drop_duplicates()
X = df.drop(columns=["${targetGuess}"])
y = df["${targetGuess}"]

num_cols = ${JSON.stringify(numCols)}
cat_cols = ${JSON.stringify(catCols)}

preprocessor = ColumnTransformer([
    ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num_cols),
    ("cat", Pipeline([("imp", SimpleImputer(strategy="most_frequent")), ("ohe", OneHotEncoder(handle_unknown="ignore"))]), cat_cols)
])

model = Pipeline([
    ("prep", preprocessor),
    ("est", ${isReg ? "RandomForestRegressor(n_estimators=200, random_state=42)" : "RandomForestClassifier(n_estimators=200, random_state=42)"})
])

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
model.fit(X_train, y_train)
print("5-Fold CV:", cross_val_score(model, X, y, cv=min(5, len(df))).mean())
print("Test Skoru:", model.score(X_test, y_test))`;

  return { rowCount, colCount: headers.length, duplicates, totalMissing, totalOutliers, healthScore, cols, pyCode };
}

function drawHistogram(canvas, col) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#040907";
  ctx.fillRect(0, 0, W, H);

  if (!col || !col.isNumeric || !col.stats.nums.length) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Histogram için sayısal bir sütun seçin.", W / 2, H / 2);
    return;
  }

  const nums = col.stats.nums;
  const min = col.stats.min;
  const max = col.stats.max === min ? min + 1 : col.stats.max;
  const bins = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(nums.length) + 2)));
  const counts = new Array(bins).fill(0);
  const binOutlier = new Array(bins).fill(false);

  for (const v of nums) {
    const idx = Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins));
    counts[idx]++;
    if (v < col.stats.lo || v > col.stats.hi) binOutlier[idx] = true;
  }

  const maxCount = Math.max(1, ...counts);
  const pad = { l: 48, r: 24, t: 30, b: 44 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const bw = plotW / bins;

  ctx.strokeStyle = "rgba(52, 211, 153, 0.14)";
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = pad.t + (plotH * g) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(W - pad.r, y);
    ctx.stroke();
  }

  counts.forEach((cnt, i) => {
    const bh = (cnt / maxCount) * plotH;
    const x = pad.l + i * bw + 6;
    const y = pad.t + plotH - bh;
    const w = Math.max(12, bw - 12);

    ctx.fillStyle = binOutlier[i] ? "#fb7185" : "#10b981";
    ctx.beginPath();
    ctx.roundRect(x, y, w, bh, [6, 6, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#ecfdf5";
    ctx.font = "700 12px JetBrains Mono, monospace";
    ctx.textAlign = "center";
    if (cnt > 0) ctx.fillText(String(cnt), x + w / 2, y - 6);

    const loVal = min + (i * (max - min)) / bins;
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 10px JetBrains Mono, monospace";
    ctx.fillText(loVal.toFixed(loVal >= 100 ? 0 : 1), x + w / 2, H - 16);
  });
}

function drawCorrelationMatrix(canvas, parsed, analysis) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#040907";
  ctx.fillRect(0, 0, W, H);

  const numCols = analysis.cols.filter((c) => c.isNumeric).slice(0, 6);
  if (numCols.length < 2) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Korelasyon matrisi için en az 2 sayısal sütun gerekir.", W / 2, H / 2);
    return;
  }

  const pearson = (ciA, ciB) => {
    const pairs = [];
    parsed.rows.forEach((r) => {
      if (!isMissingVal(r[ciA]) && !isMissingVal(r[ciB])) {
        const a = Number(String(r[ciA]).replace(",", "."));
        const b = Number(String(r[ciB]).replace(",", "."));
        if (!Number.isNaN(a) && !Number.isNaN(b)) pairs.push([a, b]);
      }
    });
    if (pairs.length < 2) return 0;
    const meanA = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
    const meanB = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
    let num = 0, da = 0, db = 0;
    for (const [a, b] of pairs) {
      num += (a - meanA) * (b - meanB);
      da += (a - meanA) ** 2;
      db += (b - meanB) ** 2;
    }
    return da && db ? num / Math.sqrt(da * db) : 0;
  };

  const n = numCols.length;
  const labelW = 120;
  const cellSize = Math.min(62, Math.floor((H - 64) / n));
  const startX = (W - (labelW + cellSize * n)) / 2 + labelW;
  const startY = 38;

  numCols.forEach((cA, i) => {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 11px JetBrains Mono, monospace";
    ctx.textAlign = "right";
    ctx.fillText(cA.name.slice(0, 14), startX - 10, startY + i * cellSize + cellSize / 2 + 4);
    ctx.textAlign = "center";
    ctx.fillText(cA.name.slice(0, 9), startX + i * cellSize + cellSize / 2, startY - 12);

    numCols.forEach((cB, j) => {
      const rVal = i === j ? 1 : pearson(cA.index, cB.index);
      const alpha = (0.18 + Math.abs(rVal) * 0.72).toFixed(2);
      ctx.fillStyle = rVal >= 0 ? `rgba(16, 185, 129, ${alpha})` : `rgba(251, 113, 133, ${alpha})`;
      const x = startX + j * cellSize + 3;
      const y = startY + i * cellSize + 3;
      ctx.beginPath();
      ctx.roundRect(x, y, cellSize - 6, cellSize - 6, 8);
      ctx.fill();

      ctx.fillStyle = "#ecfdf5";
      ctx.font = "700 12px JetBrains Mono, monospace";
      ctx.textAlign = "center";
      ctx.fillText(rVal.toFixed(2), x + (cellSize - 6) / 2, y + (cellSize - 6) / 2 + 4);
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const csvEl = document.getElementById("vd-csv-input");
  const fileEl = document.getElementById("vd-file-input");
  const dropEl = document.getElementById("vd-dropzone");
  const colSel = document.getElementById("vd-col-select");
  const logEl = document.getElementById("vd-op-log");
  const undoBtn = document.getElementById("vd-undo-btn");

  csvEl.value = PRESETS.ecommerce;

  const pushUndo = () => {
    undoStack.push(csvEl.value);
    if (undoStack.length > 20) undoStack.shift();
    undoBtn.disabled = undoStack.length === 0;
  };

  const setLog = (msg) => {
    if (logEl) logEl.textContent = msg;
  };

  const refreshAll = () => {
    const parsed = parseCSV(csvEl.value);
    if (!parsed) {
      document.getElementById("vd-kpis").innerHTML = `<div class="vd-kpi"><small>HATA</small><strong>Geçersiz CSV</strong></div>`;
      return;
    }
    const stats = analyze(parsed);

    document.getElementById("vd-kpis").innerHTML = `
      <div class="vd-kpi"><small>SAĞLIK SKORU</small><strong style="color:${stats.healthScore >= 80 ? "#10b981" : "#fbbf24"}">%${stats.healthScore}</strong></div>
      <div class="vd-kpi"><small>SATIR × SÜTUN</small><strong>${stats.rowCount} × ${stats.colCount}</strong></div>
      <div class="vd-kpi"><small>EKSİK HÜCRE</small><strong style="color:${stats.totalMissing ? "#fbbf24" : "#10b981"}">${stats.totalMissing}</strong></div>
      <div class="vd-kpi"><small>IQR AYKIRI DEĞER</small><strong style="color:${stats.totalOutliers ? "#fb7185" : "#10b981"}">${stats.totalOutliers}</strong></div>
      <div class="vd-kpi"><small>TEKRAR SATIR</small><strong style="color:${stats.duplicates ? "#fbbf24" : "#10b981"}">${stats.duplicates}</strong></div>
    `;

    // Sync numeric col dropdown
    const numCols = stats.cols.filter((c) => c.isNumeric);
    const prevSel = colSel.value;
    colSel.innerHTML = numCols.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
    if (numCols.some((c) => c.name === prevSel)) colSel.value = prevSel;

    const chosenCol = numCols.find((c) => c.name === colSel.value) || numCols[0];
    drawHistogram(document.getElementById("vd-hist-canvas"), chosenCol);
    document.getElementById("vd-hist-stats").innerHTML = chosenCol
      ? `<span>Medyan: <b>${chosenCol.stats.median.toFixed(1)}</b></span><span>Ort: <b>${chosenCol.stats.mean.toFixed(1)}</b></span><span>IQR Sınırı: <b>[${chosenCol.stats.lo.toFixed(1)} .. ${chosenCol.stats.hi.toFixed(1)}]</b></span><span>Aykırı: <b>${chosenCol.stats.outliers}</b></span>`
      : "";

    drawCorrelationMatrix(document.getElementById("vd-corr-canvas"), parsed, stats);

    // Table X-Ray
    const ths = parsed.headers.map((h) => `<th>${h}</th>`).join("");
    const trs = parsed.rows.slice(0, 120).map((r) => {
      const tds = r.map((cell, ci) => {
        const col = stats.cols[ci];
        if (isMissingVal(cell)) return `<td class="cell-miss">NaN</td>`;
        if (col?.isNumeric) {
          const n = Number(String(cell).replace(",", "."));
          if (!Number.isNaN(n) && (n < col.stats.lo || n > col.stats.hi)) return `<td class="cell-out">${cell} ⚠</td>`;
        }
        return `<td>${cell}</td>`;
      }).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    document.getElementById("vd-table-wrap").innerHTML = `<table class="vd-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;

    // Sklearn code
    document.getElementById("vd-py-code").textContent = stats.pyCode;

    // Column cards
    document.getElementById("vd-col-summary-tag").textContent = `${stats.colCount} Sütun`;
    document.getElementById("vd-cols-grid").innerHTML = stats.cols.map((c) => `
      <div class="vd-col-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${c.name}</strong>
          <span class="vd-tag">${c.isNumeric ? "Sayısal" : "Kategorik"}</span>
        </div>
        <small>${c.isNumeric ? `Ort ${c.stats.mean.toFixed(1)} • [${c.stats.min}..${c.stats.max}] • Aykırı ${c.stats.outliers}` : `Benzersiz: ${c.stats.unique} değer`}</small>
        <small style="color:${c.missing ? "#fbbf24" : "#34d399"}">Eksik: ${c.missing} (%${c.missingPct})</small>
      </div>
    `).join("");
  };

  // Presets & File Upload
  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pushUndo();
      document.querySelectorAll("[data-preset]").forEach((b) => b.classList.toggle("active", b === btn));
      csvEl.value = PRESETS[btn.dataset.preset];
      refreshAll();
      setLog(`Hazır veri kümesi yüklendi: ${btn.textContent}`);
    });
  });

  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      pushUndo();
      csvEl.value = String(ev.target.result || "").slice(0, 120000);
      refreshAll();
      setLog(`Dosya yüklendi: ${file.name}`);
    };
    reader.readAsText(file, "UTF-8");
  };
  fileEl.addEventListener("change", (e) => handleFile(e.target.files?.[0]));
  dropEl.addEventListener("dragover", (e) => { e.preventDefault(); dropEl.classList.add("drag"); });
  dropEl.addEventListener("dragleave", () => dropEl.classList.remove("drag"));
  dropEl.addEventListener("drop", (e) => { e.preventDefault(); dropEl.classList.remove("drag"); handleFile(e.dataTransfer.files?.[0]); });

  // Cleaning operations
  document.getElementById("op-fill-num").addEventListener("click", () => {
    const p = parseCSV(csvEl.value);
    if (!p) return;
    const st = analyze(p);
    let fixed = 0;
    p.rows.forEach((r) => {
      st.cols.forEach((c) => {
        if (c.isNumeric && isMissingVal(r[c.index]) && c.stats.nums.length) {
          r[c.index] = String(Number(c.stats.median.toFixed(2)));
          fixed++;
        }
      });
    });
    if (fixed) { pushUndo(); csvEl.value = toCSVString(p.headers, p.rows); refreshAll(); }
    setLog(fixed ? `${fixed} eksik sayısal hücre medyan ile dolduruldu.` : "Eksik sayısal hücre bulunamadı.");
  });

  document.getElementById("op-fill-cat").addEventListener("click", () => {
    const p = parseCSV(csvEl.value);
    if (!p) return;
    const st = analyze(p);
    let fixed = 0;
    st.cols.forEach((c) => {
      if (!c.isNumeric && c.nonEmpty.length) {
        const freq = new Map();
        c.nonEmpty.forEach((v) => freq.set(v, (freq.get(v) || 0) + 1));
        const modeVal = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
        p.rows.forEach((r) => {
          if (isMissingVal(r[c.index])) { r[c.index] = modeVal; fixed++; }
        });
      }
    });
    if (fixed) { pushUndo(); csvEl.value = toCSVString(p.headers, p.rows); refreshAll(); }
    setLog(fixed ? `${fixed} eksik kategorik hücre en sık değerle dolduruldu.` : "Eksik kategorik hücre bulunamadı.");
  });

  document.getElementById("op-dedup").addEventListener("click", () => {
    const p = parseCSV(csvEl.value);
    if (!p) return;
    const seen = new Set();
    const uniq = [];
    p.rows.forEach((r) => {
      const k = r.join("\u0001");
      if (!seen.has(k)) { seen.add(k); uniq.push(r); }
    });
    const removed = p.rows.length - uniq.length;
    if (removed) { pushUndo(); csvEl.value = toCSVString(p.headers, uniq); refreshAll(); }
    setLog(removed ? `${removed} tekrar eden satır temizlendi.` : "Tekrar eden satır yok.");
  });

  document.getElementById("op-clamp-iqr").addEventListener("click", () => {
    const p = parseCSV(csvEl.value);
    if (!p) return;
    const st = analyze(p);
    let clamped = 0;
    p.rows.forEach((r) => {
      st.cols.forEach((c) => {
        if (c.isNumeric && !isMissingVal(r[c.index])) {
          const n = Number(String(r[c.index]).replace(",", "."));
          if (!Number.isNaN(n)) {
            if (n < c.stats.lo) { r[c.index] = String(Number(c.stats.lo.toFixed(2))); clamped++; }
            else if (n > c.stats.hi) { r[c.index] = String(Number(c.stats.hi.toFixed(2))); clamped++; }
          }
        }
      });
    });
    if (clamped) { pushUndo(); csvEl.value = toCSVString(p.headers, p.rows); refreshAll(); }
    setLog(clamped ? `${clamped} aykırı değer 1.5×IQR sınırına kırpıldı.` : "IQR dışı aykırı değer bulunamadı.");
  });

  undoBtn.addEventListener("click", () => {
    if (!undoStack.length) return;
    csvEl.value = undoStack.pop();
    undoBtn.disabled = undoStack.length === 0;
    refreshAll();
    setLog("Son işlem geri alındı.");
  });

  // Tabs & Export
  document.querySelectorAll("[data-chart]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeChart = btn.dataset.chart;
      document.querySelectorAll("[data-chart]").forEach((b) => b.classList.toggle("active", b === btn));
      ["hist", "corr", "table", "code"].forEach((k) => {
        document.getElementById(`panel-${k}`)?.classList.toggle("hidden", k !== activeChart);
      });
      colSel.classList.toggle("hidden", activeChart !== "hist");
      refreshAll();
    });
  });

  csvEl.addEventListener("input", refreshAll);
  colSel.addEventListener("change", refreshAll);

  const downloadBlob = (content, filename, mime) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  document.getElementById("vd-export-csv").addEventListener("click", () => {
    const p = parseCSV(csvEl.value);
    if (!p) return;
    downloadBlob(toCSVString(p.headers, p.rows), "temiz_veri_veridoktoru.csv", "text/csv;charset=utf-8");
    setLog("Temiz CSV indirildi.");
  });

  document.getElementById("vd-copy-py").addEventListener("click", async () => {
    await navigator.clipboard.writeText(document.getElementById("vd-py-code").textContent).catch(() => {});
    setLog("Scikit-learn Pipeline Python kodu kopyalandı.");
  });

  document.getElementById("vd-dl-py").addEventListener("click", () => {
    downloadBlob(document.getElementById("vd-py-code").textContent, "veridoktoru_pipeline.py", "text/x-python");
  });

  refreshAll();
});
