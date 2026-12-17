import { useEffect, useMemo, useRef, useState } from "react";
import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import cv from "@techstark/opencv-js";
import { Upload, FileImage, FileText, ArrowRight, Download, X, Sun, Moon, GripVertical, RefreshCw, ScanLine, WandSparkles, Crop, Images, CheckCircle2, RotateCcw } from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
type Mode = "images-to-pdf" | "pdf-to-images" | "scanner";
type ImageItem = { id:string; file:File; url:string };
type Point = {x:number;y:number};
const bytesLabel=(n:number)=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
const safeName=(s:string)=>s.trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g,"-").replace(/[. ]+$/g,"")||"hasil-konversi";

function saveBlob(blob:Blob,name:string){
  const file=new File([blob],name,{type:blob.type});
  // iOS Safari supports the native share sheet for files; fall back to a normal download elsewhere.
  if(navigator.canShare?.({files:[file]}) && navigator.share){
    return navigator.share({files:[file],title:name}).catch(()=>downloadBlob(blob,name));
  }
  downloadBlob(blob,name);
}
function downloadBlob(blob:Blob,name:string){
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=name;a.rel="noopener";document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function loadImage(file:File):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Foto tidak dapat dibaca."))};img.src=url});
}
function waitForCv():Promise<any>{
  return new Promise((resolve,reject)=>{
    const started=Date.now();
    const check=()=>{const runtime=cv as unknown as {Mat?:unknown;findContours?:unknown};if(typeof runtime.Mat==="function" && typeof runtime.findContours==="function"){resolve(cv);return}if(Date.now()-started>20000){reject(new Error("OpenCV belum siap. Coba muat ulang aplikasi saat online."));return}setTimeout(check,100)};
    check();
  });
}
function orderPoints(points:Point[]){
  const sum=points.map(p=>p.x+p.y),diff=points.map(p=>p.y-p.x);
  return [points[sum.indexOf(Math.min(...sum))],points[diff.indexOf(Math.min(...diff))],points[sum.indexOf(Math.max(...sum))],points[diff.indexOf(Math.max(...diff))]];
}
async function detectAndWarp(file:File):Promise<Blob>{
  const engine=await waitForCv(),img=await loadImage(file);
  const maxSide=1000,scale=Math.min(1,maxSide/Math.max(img.width,img.height));
  const w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));
  const source=document.createElement("canvas");source.width=w;source.height=h;
  const sctx=source.getContext("2d")!;sctx.drawImage(img,0,0,w,h);
  const src=engine.imread(source),gray=new engine.Mat(),blur=new engine.Mat(),edges=new engine.Mat(),contours=new engine.MatVector(),hierarchy=new engine.Mat();
  let best:Point[]|null=null,bestArea=0;
  try{
    engine.cvtColor(src,gray,engine.COLOR_RGBA2GRAY);
    engine.GaussianBlur(gray,blur,new engine.Size(5,5),0);
    engine.Canny(blur,edges,50,150);
    engine.findContours(edges,contours,hierarchy,engine.RETR_LIST,engine.CHAIN_APPROX_SIMPLE);
    for(let i=0;i<contours.size();i++){
      const c=contours.get(i),peri=engine.arcLength(c,true),approx=new engine.Mat();
      engine.approxPolyDP(c,approx,0.02*peri,true);
      const area=Math.abs(engine.contourArea(approx));
      if(approx.rows===4 && area>bestArea && area>(w*h*0.08)){
        const pts:Point[]=[];
        for(let j=0;j<4;j++)pts.push({x:approx.intAt(j,0),y:approx.intAt(j,1)});
        best=pts;bestArea=area;
      }
      c.delete();approx.delete();
    }
    if(!best)throw new Error("Batas kertas tidak terdeteksi otomatis. Coba foto dengan kertas dan latar yang lebih kontras.");
    const [tl,tr,br,bl]=orderPoints(best);
    const width=Math.max(Math.hypot(br.x-bl.x,br.y-bl.y),Math.hypot(tr.x-tl.x,tr.y-tl.y));
    const height=Math.max(Math.hypot(tr.x-br.x,tr.y-br.y),Math.hypot(tl.x-bl.x,tl.y-bl.y));
    const outW=Math.max(1,Math.round(width)),outH=Math.max(1,Math.round(height));
    const srcPts=engine.matFromArray(4,1,engine.CV_32FC2,[tl.x,tl.y,tr.x,tr.y,br.x,br.y,bl.x,bl.y]);
    const dstPts=engine.matFromArray(4,1,engine.CV_32FC2,[0,0,outW-1,0,outW-1,outH-1,0,outH-1]);
    const transform=engine.getPerspectiveTransform(srcPts,dstPts),warped=new engine.Mat();
    engine.warpPerspective(src,warped,transform,new engine.Size(outW,outH),engine.INTER_CUBIC,engine.BORDER_REPLICATE);
    const output=document.createElement("canvas");engine.imshow(output,warped);
    srcPts.delete();dstPts.delete();transform.delete();warped.delete();
    return await new Promise((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(new Error("Gagal membuat hasil scan.")),"image/png"));
  }finally{src.delete();gray.delete();blur.delete();edges.delete();contours.delete();hierarchy.delete()}
}
async function filterImage(file:File,mode:string,contrast:number,brightness:number):Promise<Blob>{
  const img=await loadImage(file),canvas=document.createElement("canvas");
  const scale=Math.min(1,2400/Math.max(img.width,img.height));
  canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);
  const ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  ctx.filter=`brightness(${brightness}%) contrast(${contrast}%)`;
  ctx.drawImage(img,0,0,canvas.width,canvas.height);ctx.filter="none";
  if(mode==="gray"||mode==="bw"){
    const data=ctx.getImageData(0,0,canvas.width,canvas.height),d=data.data;
    for(let i=0;i<d.length;i+=4){
      const y=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
      const value=mode==="bw"?(y>155?255:0):y;
      d[i]=d[i+1]=d[i+2]=value;
    }
    ctx.putImageData(data,0,0);
  }
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Gagal memproses gambar.")),"image/jpeg",0.94));
}

export default function App(){
  const [mode,setMode]=useState<Mode>("scanner"),[dark,setDark]=useState(true);
  const [items,setItems]=useState<ImageItem[]>([]),[pdfFile,setPdfFile]=useState<File|null>(null);
  const [outputName,setOutputName]=useState("dokumen"),[quality,setQuality]=useState("high");
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(""),[error,setError]=useState("");
  const [scanSource,setScanSource]=useState<File|null>(null),[scanPreview,setScanPreview]=useState<string|null>(null);
  const [scanResult,setScanResult]=useState<Blob|null>(null),[scanFilter,setScanFilter]=useState("color");
  const [contrast,setContrast]=useState(115),[brightness,setBrightness]=useState(105);
  const [autoDetect,setAutoDetect]=useState(true);
  const imageInput=useRef<HTMLInputElement>(null),pdfInput=useRef<HTMLInputElement>(null),scanInput=useRef<HTMLInputElement>(null);
  const totalSize=useMemo(()=>items.reduce((a,x)=>a+x.file.size,0),[items]);

  function addImages(files:FileList|File[]){const valid=Array.from(files).filter(f=>f.type.startsWith("image/"));if(!valid.length){setError("Pilih file gambar yang valid.");return}setError("");setItems(old=>[...old,...valid.map(file=>({id:crypto.randomUUID(),file,url:URL.createObjectURL(file)}))])}
  function removeImage(id:string){setItems(old=>{const x=old.find(v=>v.id===id);if(x)URL.revokeObjectURL(x.url);return old.filter(v=>v.id!==id)})}
  function moveImage(i:number,dir:-1|1){setItems(old=>{const n=[...old],j=i+dir;if(j<0||j>=n.length)return old;[n[i],n[j]]=[n[j],n[i]];return n})}
  function resetAll(){items.forEach(x=>URL.revokeObjectURL(x.url));if(scanPreview)URL.revokeObjectURL(scanPreview);setItems([]);setPdfFile(null);setScanSource(null);setScanResult(null);setScanPreview(null);setError("");setStatus("")}
  async function makePdf(){
    if(!items.length){setError("Tambahkan minimal satu foto.");return}
    setBusy(true);setError("");setStatus("Menyiapkan PDF…");
    try{
      const pdf=await PDFDocument.create();
      for(let i=0;i<items.length;i++){
        setStatus(`Memproses foto ${i+1}/${items.length}…`);
        const f=items[i].file,buf=await f.arrayBuffer();let embedded:any;
        if(f.type==="image/jpeg")embedded=await pdf.embedJpg(buf);
        else if(f.type==="image/png")embedded=await pdf.embedPng(buf);
        else{const img=await loadImage(f),c=document.createElement("canvas");c.width=img.width;c.height=img.height;c.getContext("2d")!.drawImage(img,0,0);const blob=await new Promise<Blob>(r=>c.toBlob(b=>r(b!),"image/jpeg",quality==="high"?.92:quality==="medium"?.78:.58));embedded=await pdf.embedJpg(await blob.arrayBuffer())}
        const {width,height}=embedded.scale(1);const page=pdf.addPage([width,height]);page.drawImage(embedded,{x:0,y:0,width,height});
      }
      const bytes=await pdf.save();await saveBlob(new Blob([bytes as BlobPart],{type:"application/pdf"}),`${safeName(outputName)}.pdf`);setStatus("PDF selesai. Pilih Simpan ke File jika menu berbagi muncul.");
    }catch(e){setError(e instanceof Error?e.message:"Konversi gagal.");setStatus("")}finally{setBusy(false)}
  }
  async function pdfToImages(){
    if(!pdfFile){setError("Pilih PDF terlebih dahulu.");return}setBusy(true);setError("");setStatus("Membaca PDF…");
    try{
      const doc=await pdfjsLib.getDocument({data:new Uint8Array(await pdfFile.arrayBuffer())}).promise;
      const {zipSync}=await import("fflate"),entries:Record<string,Uint8Array>={};
      for(let n=1;n<=doc.numPages;n++){setStatus(`Merender halaman ${n}/${doc.numPages}…`);const page=await doc.getPage(n),vp=page.getViewport({scale:1.7}),c=document.createElement("canvas");c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await page.render({canvasContext:c.getContext("2d")!,viewport:vp}).promise;const b=await new Promise<Blob>(r=>c.toBlob(x=>r(x!),"image/png"));entries[`${safeName(outputName)}_${String(n).padStart(3,"0")}.png`]=new Uint8Array(await b.arrayBuffer());c.width=0;c.height=0}
      await saveBlob(new Blob([zipSync(entries) as BlobPart],{type:"application/zip"}),`${safeName(outputName)}_images.zip`);setStatus(`Selesai: ${doc.numPages} halaman dimasukkan ke ZIP.`);
    }catch(e){setError(e instanceof Error?e.message:"Ekspor gagal.");setStatus("")}finally{setBusy(false)}
  }
  async function runScan(){
    if(!scanSource)return;setBusy(true);setError("");setStatus(autoDetect?"Mendeteksi batas kertas dan meluruskan…":"Memuat foto…");
    try{
      const base=autoDetect?await detectAndWarp(scanSource):scanSource;
      setStatus("Menerapkan filter scan…");
      const processed=await filterImage(new File([base],scanSource.name,{type:base.type||scanSource.type}),scanFilter,contrast,brightness);
      if(scanPreview)URL.revokeObjectURL(scanPreview);
      setScanResult(processed);setScanPreview(URL.createObjectURL(processed));setStatus("Scan selesai. Periksa preview sebelum menyimpan.");
    }catch(e){setError(e instanceof Error?e.message:"Scan gagal.");setStatus("")}finally{setBusy(false)}
  }
  async function scanToPdf(){
    if(!scanResult)return;setBusy(true);setStatus("Membuat PDF…");setError("");
    try{const pdf=await PDFDocument.create(),img=await pdf.embedJpg(await scanResult.arrayBuffer()),{width,height}=img.scale(1),page=pdf.addPage([width,height]);page.drawImage(img,{x:0,y:0,width,height});const data=await pdf.save();await saveBlob(new Blob([data as BlobPart],{type:"application/pdf"}),`${safeName(outputName)}.pdf`);setStatus("PDF scan siap disimpan.")}catch(e){setError(e instanceof Error?e.message:"Gagal membuat PDF.")}finally{setBusy(false)}
  }
  async function saveScanImage(){if(scanResult)await saveBlob(scanResult,`${safeName(outputName)}.jpg`)}
  function selectScan(file?:File){if(!file)return;if(scanPreview)URL.revokeObjectURL(scanPreview);if(!file.type.startsWith("image/")){setError("Pilih foto yang valid.");return}setScanSource(file);setScanResult(null);setScanPreview(null);setOutputName(file.name.replace(/\.[^.]+$/,""));setError("");setStatus("Foto siap diproses.")}

  return <main className={dark?"app dark":"app light"}>
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark"><RefreshCw size={19}/></span><span>ubahin</span></a><div className="top-actions"><span className="privacy"><i/> Diproses di perangkat</span><button className="icon-btn" onClick={()=>setDark(v=>!v)} aria-label="Ganti tema">{dark?<Sun/>:<Moon/>}</button></div></header>
    <section className="hero"><div className="eyebrow">LOCAL FILE WORKSPACE</div><h1>Semua file, <span>satu tempat.</span></h1><p>Konversi dan scan dokumen langsung di perangkat. Tidak perlu upload ke server.</p></section>
    <section className="workspace">
      <div className="tabs">
        <button className={mode==="scanner"?"tab active":"tab"} onClick={()=>{setMode("scanner");setError("");setStatus("")}}><ScanLine size={17}/> Scanner</button>
        <button className={mode==="images-to-pdf"?"tab active":"tab"} onClick={()=>{setMode("images-to-pdf");setError("");setStatus("")}}><FileImage size={17}/> Foto ke PDF</button>
        <button className={mode==="pdf-to-images"?"tab active":"tab"} onClick={()=>{setMode("pdf-to-images");setError("");setStatus("")}}><FileText size={17}/> PDF ke Foto</button>
      </div>
      {mode==="scanner"?<div>
        <div className="section-heading"><div><h2>Document Scanner</h2><p>Ubah foto kertas menjadi hasil scan yang lurus dan bersih.</p></div><button className="text-btn" onClick={resetAll}>Reset</button></div>
        <div className="dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();selectScan(e.dataTransfer.files[0])}}>
          <div className="upload-icon"><ScanLine/></div><strong>{scanSource?scanSource.name:"Masukkan foto dokumen"}</strong><span>JPG, PNG, WEBP · Tarik foto ke sini atau pilih file</span>
          <button className="primary-btn small" onClick={()=>scanInput.current?.click()}>Pilih foto</button><input ref={scanInput} hidden type="file" accept="image/*" onChange={e=>selectScan(e.target.files?.[0])}/>
        </div>
        {scanSource&&<div className="scanner-controls">
          <label className="toggle-row"><input type="checkbox" checked={autoDetect} onChange={e=>setAutoDetect(e.target.checked)}/><span><b>Auto detect & perspective correction</b><small>Deteksi empat sudut kertas menggunakan OpenCV.</small></span></label>
          <div className="field"><label>Mode scan</label><div className="filter-options">{[{id:"color",label:"Enhanced color"},{id:"gray",label:"Grayscale"},{id:"bw",label:"Black & white"}].map(x=><button key={x.id} className={scanFilter===x.id?"filter-chip selected":"filter-chip"} onClick={()=>setScanFilter(x.id)}>{x.label}</button>)}</div></div>
          <div className="range-row"><label>Brightness <b>{brightness}%</b></label><input type="range" min="70" max="150" value={brightness} onChange={e=>setBrightness(+e.target.value)}/></div>
          <div className="range-row"><label>Contrast <b>{contrast}%</b></label><input type="range" min="70" max="180" value={contrast} onChange={e=>setContrast(+e.target.value)}/></div>
          <div className="field"><label>Nama file hasil</label><input className="plain-input" value={outputName} onChange={e=>setOutputName(e.target.value)}/></div>
          <button className="primary-btn convert-btn" disabled={busy} onClick={runScan}><WandSparkles size={17}/> Proses Scan</button>
        </div>}
        {scanPreview&&<div className="scan-result"><div className="section-heading"><div><h2>Hasil scan</h2><p>Periksa hasil sebelum menyimpan.</p></div><button className="text-btn" onClick={()=>{if(scanPreview)URL.revokeObjectURL(scanPreview);setScanResult(null);setScanPreview(null)}}><RotateCcw size={14}/> Ulangi</button></div><img className="scan-preview" src={scanPreview} alt="Preview hasil scan"/><div className="result-actions"><button className="primary-btn" onClick={saveScanImage}><Download size={16}/> Simpan JPG</button><button className="primary-btn" onClick={scanToPdf}><FileText size={16}/> Simpan PDF</button></div></div>}
      </div>:mode==="images-to-pdf"?<div>
        <div className="section-heading"><div><h2>Foto ke PDF</h2><p>Gabungkan beberapa foto menjadi satu dokumen.</p></div><button className="text-btn" onClick={resetAll}>Bersihkan</button></div>
        <div className="dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addImages(e.dataTransfer.files)}}><div className="upload-icon"><Upload/></div><strong>Tarik foto ke sini</strong><span>atau pilih dari perangkat</span><button className="primary-btn small" onClick={()=>imageInput.current?.click()}>Pilih foto</button><input ref={imageInput} hidden type="file" accept="image/*" multiple onChange={e=>e.target.files&&addImages(e.target.files)}/></div>
        {items.length>0&&<div className="file-list"><div className="list-meta"><strong>{items.length} foto dipilih</strong><span>{bytesLabel(totalSize)}</span></div>{items.map((x,i)=><div className="file-row" key={x.id}><img src={x.url}/><div className="file-info"><strong>{x.file.name}</strong><span>{bytesLabel(x.file.size)}</span></div><div className="row-actions"><button disabled={i===0} onClick={()=>moveImage(i,-1)}><GripVertical size={16}/></button><button onClick={()=>removeImage(x.id)}><X size={16}/></button></div></div>)}</div>}
        <div className="settings"><div className="field"><label>Nama file PDF</label><input className="plain-input" value={outputName} onChange={e=>setOutputName(e.target.value)}/></div><div className="field"><label>Kualitas</label><select value={quality} onChange={e=>setQuality(e.target.value)}><option value="high">Tinggi</option><option value="medium">Sedang</option><option value="low">Rendah</option></select></div></div>
        <button className="primary-btn convert-btn" disabled={busy||!items.length} onClick={makePdf}>Buat PDF <ArrowRight size={17}/></button>
      </div>:<div>
        <div className="section-heading"><div><h2>PDF ke Foto</h2><p>Ekspor setiap halaman PDF menjadi PNG dalam ZIP.</p></div><button className="text-btn" onClick={resetAll}>Bersihkan</button></div>
        <div className="dropzone compact" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f?.type==="application/pdf"){setPdfFile(f);setOutputName(f.name.replace(/\.pdf$/i,""))}else setError("Pilih file PDF.")}}><div className="upload-icon"><FileText/></div><strong>{pdfFile?.name||"Pilih file PDF"}</strong><span>{pdfFile?bytesLabel(pdfFile.size):"Tarik PDF ke sini atau pilih file"}</span><button className="primary-btn small" onClick={()=>pdfInput.current?.click()}>Pilih PDF</button><input ref={pdfInput} hidden type="file" accept="application/pdf,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f){setPdfFile(f);setOutputName(f.name.replace(/\.pdf$/i,""))}}}/></div>
        <div className="field name-field"><label>Nama file ZIP</label><input className="plain-input" value={outputName} onChange={e=>setOutputName(e.target.value)}/></div>
        <button className="primary-btn convert-btn" disabled={busy||!pdfFile} onClick={pdfToImages}>Ekspor ke PNG <ArrowRight size={17}/></button>
      </div>}
      {status&&<div className="status"><span className={busy?"spinner":"status-check"}>{busy?"":"✓"}</span>{status}</div>}{error&&<div className="error">{error}</div>}
    </section>
    <section className="features"><div><span className="feature-icon"><FileImage/></span><strong>Image Tools</strong><p>Konversi format gambar umum belum tersedia di build ini.</p></div><div><span className="feature-icon"><ScanLine/></span><strong>Document Scanner</strong><p>Deteksi sudut dan koreksi perspektif.</p></div><div><span className="feature-icon"><Images/></span><strong>Batch ready</strong><p>Gabungkan banyak gambar ke PDF.</p></div><div><span className="feature-icon"><CheckCircle2/></span><strong>Local processing</strong><p>File tidak diunggah ke server.</p></div></section>
    <footer>ubahin · Satu aplikasi untuk semua kebutuhan file.</footer>
  </main>
}