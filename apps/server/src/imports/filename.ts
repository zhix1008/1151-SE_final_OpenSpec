// Multipart filename headers may be decoded as Latin-1 by the upload parser.
// Only undo that decoding if the bytes form valid UTF-8; preserve real Unicode names.
export function uploadFilename(name:string){
 if(!/^[\u0000-\u00ff]*$/.test(name))return name;
 try{return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(name,'latin1'));}
 catch{return name;}
}
