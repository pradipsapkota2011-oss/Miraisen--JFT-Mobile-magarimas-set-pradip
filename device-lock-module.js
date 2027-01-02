import { getDocFromServer, doc } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
export function requireDeviceId(){
  let id="";
  try{if(window.Android && typeof window.Android.getDeviceId==="function")id=String(window.Android.getDeviceId()).toLowerCase();}catch(_){}
  if(!/^[a-f0-9]{64}$/.test(id))throw Object.assign(new Error("विद्यार्थीले नयाँ Miraisen Android App बाट मात्र Mock Test खोल्नुहोस्।"),{code:"device/app-required"});
  return id;
}
export async function verifyRegisteredDevice(db,user){
  const id=requireDeviceId();
  if(!user)throw new Error("Login required.");
  try{await getDocFromServer(doc(db,"deviceChecks",user.uid,"keys",id));}
  catch(e){if(/(^|\/)permission-denied$/.test(String(e?.code||"")))throw Object.assign(new Error("यो Device अधिकृत छैन। Admin लाई सम्पर्क गर्नुहोस्।"),{code:"device/not-authorized"});throw e;}
  return id;
}
