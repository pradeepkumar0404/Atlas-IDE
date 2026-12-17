import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const crcTable = (() => { const t = new Uint32Array(256); for (let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t; })();
function crc32(data){let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const u16=(n)=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b}; const u32=(n)=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b};

/** Create a deterministic ZIP-based .atlas-ext. Symlinks and package-manager trees are excluded. */
export async function packExtension(directory, output) {
  const root=await fs.realpath(directory), files=[];
  async function walk(dir,rel=''){for(const ent of await fs.readdir(dir,{withFileTypes:true})){if(['.git','node_modules','.DS_Store'].includes(ent.name))continue;const abs=path.join(dir,ent.name),name=path.posix.join(rel,ent.name),st=await fs.lstat(abs);if(st.isSymbolicLink())throw new Error(`Package cannot contain symlinks: ${name}`);if(st.isDirectory())await walk(abs,name);else if(st.isFile()){if(st.size>30*1024*1024)throw new Error(`Package file too large: ${name}`);files.push({name,data:await fs.readFile(abs)});}}}
  await walk(root);files.sort((a,b)=>a.name.localeCompare(b.name)); if(!files.some(f=>f.name==='atlas-extension.json'))throw new Error('atlas-extension.json is required');
  const locals=[],centrals=[];let offset=0;
  for(const f of files){const name=Buffer.from(f.name),compressed=zlib.deflateRawSync(f.data,{level:9}),crc=crc32(f.data),method=8;
    const local=Buffer.concat([u32(0x04034b50),u16(20),u16(0x800),u16(method),u16(0),u16(0),u32(crc),u32(compressed.length),u32(f.data.length),u16(name.length),u16(0),name,compressed]);locals.push(local);
    centrals.push(Buffer.concat([u32(0x02014b50),u16(0x0314),u16(20),u16(0x800),u16(method),u16(0),u16(0),u32(crc),u32(compressed.length),u32(f.data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),name]));offset+=local.length;
  }
  const central=Buffer.concat(centrals),end=Buffer.concat([u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),u32(central.length),u32(offset),u16(0)]),archive=Buffer.concat([...locals,central,end]);
  await fs.writeFile(output,archive,{mode:0o600});return {file:output,bytes:archive.length,sha256:crypto.createHash('sha256').update(archive).digest('hex')};
}

/** Extract supported ZIP entries with path, size, CRC and symlink checks. */
export async function unpackExtension(archivePath, destination) {
  const bytes=await fs.readFile(archivePath);if(bytes.length>100*1024*1024)throw new Error('Extension package exceeds 100 MB');let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){eocd=i;break;}
  if(eocd<0)throw new Error('Invalid .atlas-ext ZIP package');const count=bytes.readUInt16LE(eocd+10),centralSize=bytes.readUInt32LE(eocd+12),centralOffset=bytes.readUInt32LE(eocd+16);if(count>10000||centralOffset+centralSize>eocd)throw new Error('Invalid extension package directory');
  let cursor=centralOffset,total=0;await fs.mkdir(destination,{recursive:true});
  for(let i=0;i<count;i++){if(bytes.readUInt32LE(cursor)!==0x02014b50)throw new Error('Invalid extension package entry');const made=bytes.readUInt16LE(cursor+4),flags=bytes.readUInt16LE(cursor+8),method=bytes.readUInt16LE(cursor+10),crc=bytes.readUInt32LE(cursor+16),csize=bytes.readUInt32LE(cursor+20),usize=bytes.readUInt32LE(cursor+24),nl=bytes.readUInt16LE(cursor+28),el=bytes.readUInt16LE(cursor+30),cl=bytes.readUInt16LE(cursor+32),external=bytes.readUInt32LE(cursor+38),localOffset=bytes.readUInt32LE(cursor+42),name=bytes.subarray(cursor+46,cursor+46+nl).toString('utf8');cursor+=46+nl+el+cl;
    if(flags&1||![0,8].includes(method)||name.includes('\\')||name.startsWith('/')||/^[a-z]:/i.test(name)||name.split('/').includes('..')||name.includes('\0'))throw new Error(`Unsafe or unsupported package entry: ${name}`);
    const unixMode=made>>8===3?external>>>16:0;if((unixMode&0o170000)===0o120000)throw new Error(`Symbolic links are not allowed: ${name}`);
    total+=usize;if(total>200*1024*1024||usize>30*1024*1024)throw new Error('Uncompressed extension exceeds size limits');
    if(bytes.readUInt32LE(localOffset)!==0x04034b50)throw new Error('Invalid package local header');const lnl=bytes.readUInt16LE(localOffset+26),lel=bytes.readUInt16LE(localOffset+28),start=localOffset+30+lnl+lel,comp=bytes.subarray(start,start+csize);if(comp.length!==csize)throw new Error('Truncated extension package');
    const data=method===0?Buffer.from(comp):zlib.inflateRawSync(comp,{maxOutputLength:30*1024*1024});if(data.length!==usize||crc32(data)!==crc)throw new Error(`Integrity check failed for ${name}`);
    const target=path.resolve(destination,...name.split('/'));if(target!==destination&&!target.startsWith(destination+path.sep))throw new Error(`Package path escapes destination: ${name}`);
    if(name.endsWith('/'))await fs.mkdir(target,{recursive:true});else{await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,data,{flag:'wx',mode:0o600});}
  }
  if(!await fs.stat(path.join(destination,'atlas-extension.json')).then(s=>s.isFile(),()=>false))throw new Error('atlas-extension.json is required');
  return {sha256:crypto.createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
}
