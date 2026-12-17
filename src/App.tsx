import { useMemo, useRef, useState } from "react";
import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Upload, FileImage, FileText, ArrowRight, Download, X, Sun, Moon, GripVertical, RefreshCw } from "lucide-react";
import "./style.css";

// Worker source is resolved from the installed pdfjs-dist package.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type Mode = "images-to-pdf" | "pdf-to-images";
type ImageItem = { id: string; file: File; url: string };

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

function safeBaseName(value: string) {
  return value.trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/[. ]+$/g, "") || "hasil-konversi";
}

export default function App() {
  const [mode, setMode] = useState<Mode>("images-to-pdf");
  const [items, setItems] = useState<ImageItem[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [outputName, setOutputName] = useState("dokumen");
  const [quality, setQuality] = useState("high");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [readyOutput, setReadyOutput] = useState<{ blob: Blob; name: string } | null>(null);
  const [error, setError] = useState("");
  const [dark, setDark] = useState(true);
  const [dragging, setDragging] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);

  const totalSize = useMemo(() => items.reduce((sum, item) => sum + item.file.size, 0), [items]);

  function addImages(files: FileList | File[]) {
    const accepted = Array.from(files).filter(file => file.type.startsWith("image/"));
    if (!accepted.length) {
      setError("Pilih file gambar yang valid, seperti JPG, PNG, atau WEBP.");
      return;
    }
    setError(""); setReadyOutput(null); setProgress("");
    setItems(old => [...old, ...accepted.map(file => ({
      id: crypto.randomUUID(), file, url: URL.createObjectURL(file)
    }))]);
  }

  function removeImage(id: string) {
    setItems(old => {
      const target = old.find(item => item.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return old.filter(item => item.id !== id);
    });
  }

  function moveImage(index: number, direction: -1 | 1) {
    setItems(old => {
      const next = [...old];
      const target = index + direction;
      if (target < 0 || target >= next.length) return old;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function imageToPdf() {
    if (!items.length) return setError("Tambahkan minimal satu foto terlebih dahulu.");
    setBusy(true); setError(""); setProgress("Menyiapkan dokumen PDF…");
    try {
      const pdf = await PDFDocument.create();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setProgress(`Memproses foto ${i + 1} dari ${items.length}…`);
        const bytes = await item.file.arrayBuffer();
        let embedded;
        const type = item.file.type.toLowerCase();
        if (type === "image/jpeg" || type === "image/jpg") {
          embedded = await pdf.embedJpg(bytes);
        } else if (type === "image/png") {
          embedded = await pdf.embedPng(bytes);
        } else {
          // Normalize WEBP/HEIC/GIF/etc. through browser decoding to JPEG.
          const bitmap = await createImageBitmap(item.file);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width; canvas.height = bitmap.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Browser tidak dapat membuat canvas.");
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          const blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(b => b ? resolve(b) : reject(new Error("Gagal membaca gambar.")), "image/jpeg",
              quality === "high" ? 0.92 : quality === "medium" ? 0.78 : 0.58)
          );
          embedded = await pdf.embedJpg(await blob.arrayBuffer());
        }
        const { width, height } = embedded.scale(1);
        const page = pdf.addPage([width, height]);
        page.drawImage(embedded, { x: 0, y: 0, width, height });
      }
      setProgress("Menyimpan PDF…");
      const bytes = await pdf.save();
      setReadyOutput({ blob: new Blob([bytes as BlobPart], { type: "application/pdf" }), name: `${safeBaseName(outputName)}.pdf` });
      setProgress("PDF selesai dibuat. Tekan Simpan PDF untuk menyimpannya ke perangkat.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Konversi gagal.");
      setProgress("");
    } finally { setBusy(false); }
  }

  async function pdfToImages() {
    if (!pdfFile) return setError("Pilih file PDF terlebih dahulu.");
    setBusy(true); setError(""); setProgress("Membaca PDF…");
    try {
      const data = new Uint8Array(await pdfFile.arrayBuffer());
      const doc = await pdfjsLib.getDocument({ data }).promise;
      const zip = await import("fflate");
      const entries: Record<string, Uint8Array> = {};
      for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
        setProgress(`Merender halaman ${pageNo} dari ${doc.numPages}…`);
        const page = await doc.getPage(pageNo);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Browser tidak dapat membuat canvas.");
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(b => b ? resolve(b) : reject(new Error("Gagal membuat gambar.")), "image/png")
        );
        entries[`${safeBaseName(outputName)}_${String(pageNo).padStart(3, "0")}.png`] =
          new Uint8Array(await blob.arrayBuffer());
        canvas.width = 0; canvas.height = 0;
      }
      setProgress("Mengemas gambar ke ZIP…");
      const zipped = zip.zipSync(entries, { level: 1 });
      setReadyOutput({ blob: new Blob([zipped], { type: "application/zip" }), name: `${safeBaseName(outputName)}_images.zip` });
      setProgress(`Selesai. ${doc.numPages} halaman siap disimpan sebagai ZIP.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Konversi PDF gagal.");
      setProgress("");
    } finally { setBusy(false); }
  }

  async function saveOutput() {
    if (!readyOutput) return;
    const file = new File([readyOutput.blob], readyOutput.name, { type: readyOutput.blob.type });
    try {
      // On iOS, the native share sheet exposes "Save to Files".
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: readyOutput.name });
        return;
      }
    } catch (e) {
      // A user-cancelled share sheet should not trigger an unexpected second download.
      if (e instanceof Error && e.name === "AbortError") return;
    }
    // Fallback for browsers without file sharing support.
    const url = URL.createObjectURL(readyOutput.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = readyOutput.name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function reset() {
    items.forEach(item => URL.revokeObjectURL(item.url));
    setItems([]); setPdfFile(null); setError(""); setProgress(""); setReadyOutput(null);
  }

  return (
    <main className={dark ? "app dark" : "app light"}>
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-mark"><RefreshCw size={19}/></span><span>ubahin</span></a>
        <div className="top-actions"><span className="privacy"><span className="dot"/> Diproses di perangkat</span>
          <button className="icon-btn" onClick={() => setDark(v => !v)} aria-label="Ganti tema">{dark ? <Sun/> : <Moon/>}</button>
        </div>
      </header>

      <section className="hero">
        <div className="eyebrow">LOCAL FILE CONVERTER</div>
        <h1>Ubah file, <span>tanpa ribet.</span></h1>
        <p>Konversi foto ke PDF atau ekstrak halaman PDF menjadi gambar. File tetap di perangkatmu.</p>
      </section>

      <section className="workspace">
        <div className="tabs">
          <button className={mode === "images-to-pdf" ? "tab active" : "tab"} onClick={() => { setMode("images-to-pdf"); setError(""); setProgress(""); }}>
            <FileImage size={17}/> Foto ke PDF
          </button>
          <button className={mode === "pdf-to-images" ? "tab active" : "tab"} onClick={() => { setMode("pdf-to-images"); setError(""); setProgress(""); }}>
            <FileText size={17}/> PDF ke Foto
          </button>
        </div>

        {mode === "images-to-pdf" ? <>
          <div className="section-heading"><div><h2>Masukkan foto</h2><p>JPG, PNG, WEBP, dan format gambar yang didukung browser.</p></div>
            <button className="text-btn" onClick={reset} disabled={!items.length}>Bersihkan</button></div>
          <div className={`dropzone ${dragging ? "dragging" : ""}`} onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); addImages(e.dataTransfer.files); }}>
            <div className="upload-icon"><Upload/></div><strong>Tarik foto ke sini</strong><span>atau pilih dari perangkat</span>
            <button className="primary-btn small" onClick={() => imageInput.current?.click()}>Pilih foto</button>
            <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={e => e.target.files && addImages(e.target.files)}/>
          </div>
          {items.length > 0 && <div className="file-list">
            <div className="list-meta"><strong>{items.length} foto dipilih</strong><span>{formatBytes(totalSize)}</span></div>
            {items.map((item, index) => <div className="file-row" key={item.id}>
              <img src={item.url} alt={item.file.name}/><div className="file-info"><strong>{item.file.name}</strong><span>{formatBytes(item.file.size)}</span></div>
              <div className="row-actions"><button title="Naikkan urutan" onClick={() => moveImage(index, -1)} disabled={index === 0}><GripVertical size={16}/></button>
                <button title="Hapus" onClick={() => removeImage(item.id)}><X size={17}/></button></div>
            </div>)}
          </div>}
          <div className="settings">
            <div className="field"><label>Nama file hasil</label><div className="name-input"><input value={outputName} onChange={e => setOutputName(e.target.value)} placeholder="nama-file"/><span>.pdf</span></div></div>
            <div className="field"><label>Kualitas gambar</label><select value={quality} onChange={e => setQuality(e.target.value)}><option value="high">Tinggi</option><option value="medium">Sedang</option><option value="low">Rendah</option></select></div>
          </div>
          <button className="primary-btn convert-btn" disabled={busy || !items.length} onClick={imageToPdf}>Buat PDF <ArrowRight size={17}/></button>
        </> : <>
          <div className="section-heading"><div><h2>Pilih file PDF</h2><p>Setiap halaman akan diekspor menjadi satu gambar PNG.</p></div>
            <button className="text-btn" onClick={reset} disabled={!pdfFile}>Bersihkan</button></div>
          <div className="dropzone compact" onClick={() => pdfInput.current?.click()} onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file?.type === "application/pdf") { setPdfFile(file); setReadyOutput(null); setProgress(""); setOutputName(file.name.replace(/\.pdf$/i, "")); } else setError("Pilih file PDF."); }}>
            <div className="upload-icon"><FileText/></div><strong>{pdfFile ? pdfFile.name : "Pilih atau tarik file PDF ke sini"}</strong>
            <span>{pdfFile ? formatBytes(pdfFile.size) : "File PDF saja"}</span>
            <button className="primary-btn small" onClick={e => { e.stopPropagation(); pdfInput.current?.click(); }}>Pilih PDF</button>
            <input ref={pdfInput} type="file" accept="application/pdf,.pdf" hidden onChange={e => { const file = e.target.files?.[0]; if (file) { setPdfFile(file); setReadyOutput(null); setProgress(""); setOutputName(file.name.replace(/\.pdf$/i, "")); } }}/>
          </div>
          <div className="settings single"><div className="field"><label>Nama file hasil (nama ZIP)</label><div className="name-input"><input value={outputName} onChange={e => setOutputName(e.target.value)}/><span>_images.zip</span></div></div></div>
          <button className="primary-btn convert-btn" disabled={busy || !pdfFile} onClick={pdfToImages}>Ekspor ke PNG <ArrowRight size={17}/></button>
        </>}

        {(busy || progress) && <div className="status"><div className="spinner"/><span>{progress}</span></div>}
        {readyOutput && <button className="primary-btn convert-btn" onClick={saveOutput}>
          <Download size={17}/> Simpan {readyOutput.name.toLowerCase().endsWith(".pdf") ? "PDF" : "ZIP"}
        </button>}
        {error && <div className="error">{error}</div>}
      </section>

      <section className="features">
        <div><span className="feature-icon"><Download/></span><strong>Hasil langsung diunduh</strong><p>File output dibuat di browser.</p></div>
        <div><span className="feature-icon"><FileImage/></span><strong>Multi-file</strong><p>Gabungkan banyak foto dalam satu PDF.</p></div>
        <div><span className="feature-icon"><RefreshCw/></span><strong>Privasi lokal</strong><p>Tidak ada upload ke server.</p></div>
      </section>
      <footer>ubahin · File tetap milikmu, proses tetap di perangkatmu.</footer>
    </main>
  );
}