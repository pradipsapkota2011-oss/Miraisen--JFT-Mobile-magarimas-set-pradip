/* Shared app-only entry gate. Static GitHub files are still public. */
import {initializeApp,getApps,getApp} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import {getAuth,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import {getFirestore,doc,getDocFromServer} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
import {firebaseConfig} from "./firebase-config.js";
import {requireDeviceId,verifyRegisteredDevice} from "./device-lock-module.js?v=20270102-device1";

const gate=document.getElementById("miraisenDeviceGate");
const status=document.getElementById("miraisenDeviceStatus");
async function openVerifiedTest(){
  requireDeviceId();
  const app=getApps().length?getApp():initializeApp(firebaseConfig);
  const auth=getAuth(app),db=getFirestore(app);
  const user=await new Promise((resolve,reject)=>{
    const unsubscribe=onAuthStateChanged(auth,u=>{unsubscribe();resolve(u);},reject);
  });
  if(!user)throw new Error("पहिले Miraisen App मा Login गर्नुहोस्।");
  const profile=await getDocFromServer(doc(db,"users",user.uid));
  if(!profile.exists()||profile.data().accessStatus!=="approved")throw new Error("Admin Approval आवश्यक छ।");
  await verifyRegisteredDevice(db,user);
  // Only load original mock-test scripts after a verified login.
  document.documentElement.removeAttribute("data-miraisen-locked");
  gate.remove();
  for(const item of document.querySelectorAll("script[data-miraisen-test-src]")){
    await new Promise((resolve,reject)=>{
      const s=document.createElement("script");
      s.src=item.dataset.miraisenTestSrc;
      s.async=false;
      s.onload=resolve;s.onerror=()=>reject(new Error("Mock test script load failed: "+s.src));
      item.replaceWith(s);
    });
  }
}
openVerifiedTest().catch(e=>{
  // If original scripts fail after authentication, display a visible error.
  document.documentElement.removeAttribute("data-miraisen-locked");
  document.body.replaceChildren(gate);
  status.textContent=e?.message||String(e);
});
