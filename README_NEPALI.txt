MIRAISEN LANGUAGE CENTER — STUDENT MANAGEMENT ADD-ON
====================================================
यो package तपाईंको Miraisen--JFT-Mobile-magarimas-set-pradip repository को main
branch मा भएको Firebase Login, existing Admin र Firestore rules हेरेर बनाइएको हो।
यो full repository होइन — केवल थप्ने/अपडेट गर्ने files हुन्।

१. GitHub मा repository खोल्नुहोस्। पहिले backup राख्नुहोस्।
२. ZIP extract गर्नुहोस्। management.html, management.css, management.js नयाँ
   files का रूपमा उही root मा upload गर्नुहोस् (index.html भएको ठाउँ)।
३. Admin Dashboard बाट Student Management खोल्न admin.html मा यो link थप्नुस्:
   <a href="management.html">Student Management</a>
   ZIP को admin.html मा link पहिले नै थपिएको छ। यदि हालको admin.html मा
   23 Dec 2026 पछि थप update भएको छ भने replace नगर्नुहोस्; link मात्र थप्नुहोस्।
४. firestore.rules यो ZIP मा छ: यसले existing users र testAttempts नियम जस्ताको
   तस्तै राखेर पाँच नयाँ collections मा verified administrator को access थप्छ।
   यदि तपाईंले Firebase Console मा यसअघि अन्य नयाँ नियम थप्नुभएको छ भने
   पुरानो नियम overwrite नगर्नुहोस्; mlc* खण्ड मात्र merge गर्नुहोस्।
५. Firebase Console > तपाईंको existing project > Firestore Database > Rules
   मा backup लिएर merged rules Paste > Publish गर्नुहोस्।
   GitHub मा firestore.rules upload गर्दा मात्र Firebase मा rules publish हुँदैन।
६. GitHub Pages deploy भएपछि यो खोल्नुहोस्:
   https://pradipsapkota2011-oss.github.io/Miraisen--JFT-Mobile-magarimas-set-pradip/management.html
७. अहिलेको verified administrator Gmail account बाट login गर्नुहोस्।
   पहिला एउटा test course (JFT), batch (Morning), dummy student र 1000 रुपैयाँ
   total fee राखेर परीक्षण गर्नुहोस्। वास्तविक विद्यार्थी data अघि परीक्षण सक्नुहोस्।

प्रयोग:
- Courses & batches: course को default fee र हरेक batch को start/end time राख्ने।
- Students: विद्यार्थी दर्ता, photo (optional), contact, course/batch, fee, status।
- ID cards: actual QR code generate गरी print गर्नुहोस्। QR मा random student
  ID मात्र हुन्छ, नाम, fee वा phone हुँदैन।
- QR attendance: Start camera र permission; QR scan गर्दा नेपाल समयको त्यस दिनको
  attendance एकपटक मात्र record हुन्छ (per student per batch per Nepal date);
  manual entry वा USB scanner को keyboard input + Enter पनि support गर्छ।
  एउटै ID दोहोर्‍याएर test गर्नुहोस्। Duplicate attendance थपिनु हुँदैन।
- Fee: installment save गर्दा paid र remaining atomic transaction बाट update हुन्छ।
  पूर्ण शुल्कभन्दा बढी payment स्वीकार हुँदैन। Receipt print र CSV export हुन्छ।
  शुल्कको history delete/edit गर्ने feature छैन; गलत payment correction का लागि
  भविष्यमा audited adjustment workflow थप्नुपर्छ।
- Reports: filter by day/batch and export attendance/student/fee CSV.
- हाल admin-only हो; teacher, receptionist, student fee portal र session-by-session
  attendance, late/absent calculation, barcode generation छुट्टै phase का काम हुन्।
  Student ले पुरानै JFT login/test प्रयोग गर्न सक्छ। नयाँ student registration र
  पुरानो JFT access request स्वतः merge हुँदैन।

सुरक्षा / सीमाहरू:
- Firebase rules ले verified existing administrator बाहेक collections पढ्न/लेख्न
  दिंदैन। Public GitHub मा वास्तविक student details वा payment data नहाल्नुहोस्।
- QR generator र camera scanner browser मा काम गर्ने pinned external JS libraries
  प्रयोग गर्छन्; internet र camera permission आवश्यक छ। QR मा student ID मात्र छ।
- वास्तविक Firebase database मा यस workspace बाट login/deploy वा end-to-end test
  गरिएको छैन। JavaScript syntax र package integrity जाँच गरिएको छ।
- यो सानो/मध्यम institute का लागि पहिलो version हो; सबै records refresh गर्दा
  पढिन्छन्। ठूलो scale मा pagination/date-indexed query र finer staff permissions
  थप्नु उचित हुन्छ।
- QR ID copy गर्न मिल्ने भएकाले staff ले scan गर्दा फोटो/नाम मिलाउनुहोस्।

Existing files to keep: index.html, sets.html, login.html, script.js, questions.js,
firebase-config.js, firebase-security.js, all media files, firebase.json.
