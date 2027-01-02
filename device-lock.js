/* Miraisen Spark device binding. Device ID is a client identifier, not attestation. */
(function(){
  "use strict";
  function requireId(){
    let id="";
    try{if(window.Android && typeof window.Android.getDeviceId==="function")id=String(window.Android.getDeviceId()).toLowerCase();}catch(_){}
    if(!/^[a-f0-9]{64}$/.test(id)){
      const e=new Error("विद्यार्थीले Device Lock सहितको नयाँ Miraisen Android App बाट मात्र Login गर्नुहोस्।");
      e.code="device/app-required"; throw e;
    }
    return id;
  }
  function denied(e){return /(^|\/)permission-denied$/.test(String(e?.code||""));}
  function locked(){const e=new Error("यो ID अर्को मोबाइलमा Register भएको छ वा Device Reset आवश्यक छ। Miraisen Admin लाई सम्पर्क गर्नुहोस्।");e.code="device/not-authorized";return e;}
  function checkRef(db,uid,id){return db.collection("deviceChecks").doc(uid).collection("keys").doc(id);}
  async function verify(db,user){
    const id=requireId();
    if(!user)throw new Error("Login required.");
    try{await checkRef(db,user.uid,id).get({source:"server"});return id;}
    catch(e){if(denied(e))throw locked();throw e;}
  }
  async function registerOrVerify(db,user){
    const id=requireId();
    try{return await verify(db,user);}
    catch(e){if(e.code!=="device/not-authorized")throw e;}
    // This document is create-only for students: two devices cannot overwrite each other.
    try{
      await db.collection("deviceLocks").doc(user.uid).set({
        uid:user.uid,deviceId:id,registeredAt:firebase.firestore.FieldValue.serverTimestamp()
      });
    }catch(e){if(!denied(e))throw e;}
    // Required even after a successfully attempted create (or a race).
    return await verify(db,user);
  }
  window.MiraisenDevice=Object.freeze({requireId,verify,registerOrVerify});
})();
