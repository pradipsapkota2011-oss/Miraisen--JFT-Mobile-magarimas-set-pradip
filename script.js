let userAnswers = [];
let currentQuestion = 0;
let totalSeconds = 60 * 60;
let submitted = false;

// =========================================================
// FIREBASE SECURE TEST SETTINGS
// Correct answers are not stored in the public questions.js.
// Preserve the existing secure grading service. Answers are not added to questions.js.
// =========================================================
const MOCK_TEST_ID = "JFT-MOCK-01";
let secureAttemptId = null;
let secureSubmitResult = null;
let timerIntervalId = null;
let testAppStarted = false;
let deadline = null;
const flaggedQuestions = new Set();

// =========================================================
// EXAM CAPTURE / LEAK PROTECTION (WEB BEST-EFFORT)
// Activates ONLY after Firebase confirms an approved user and
// startAttempt() succeeds. login.html is not affected.
// Browser pages cannot fully block OS-level screenshots/recorders;
// this layer hides on focus/tab changes, blocks common capture/copy/
// print/devtools shortcuts, pauses audio, and shows an identity watermark.
// =========================================================
let examProtectionActive = false;
let examProtectionHandlersBound = false;
let examProtectionPaused = false;
let examProtectionEmail = "";
let examProtectionViolationCount = 0;

function ensureExamProtectionUi(){
  let watermark = document.getElementById("examWatermark");
  if(!watermark){
    watermark = document.createElement("div");
    watermark.id = "examWatermark";
    watermark.setAttribute("aria-hidden", "true");
    document.body.appendChild(watermark);
  }

  let overlay = document.getElementById("examSecurityOverlay");
  if(!overlay){
    overlay = document.createElement("div");
    overlay.id = "examSecurityOverlay";
    overlay.innerHTML = `
      <div class="exam-security-card">
        <div class="exam-security-icon">🔒</div>
        <h2>Mock Test Protected</h2>
        <p id="examSecurityReason">For security, the test content is hidden.</p>
        <p class="exam-security-small">Return to this tab and press Resume Test.</p>
        <button id="examSecurityResumeBtn" type="button">Resume Test</button>
      </div>
    `;
    document.body.appendChild(overlay);

    const resumeBtn = overlay.querySelector("#examSecurityResumeBtn");
    if(resumeBtn){
      resumeBtn.addEventListener("click", () => {
        if(document.hidden || !document.hasFocus()){
          const reason = overlay.querySelector("#examSecurityReason");
          if(reason) reason.textContent = "Please return to this tab/window first, then press Resume Test.";
          return;
        }
        resumeExamProtection();
      });
    }
  }

  return { watermark, overlay };
}

function buildExamWatermark(email){
  const { watermark } = ensureExamProtectionUi();
  if(!watermark) return;
  const safeEmail = String(email || "Approved Candidate");
  watermark.innerHTML = "";
  for(let i = 0; i < 18; i++){
    const item = document.createElement("span");
    item.textContent = `${safeEmail} • Miraisen Language Center`;
    watermark.appendChild(item);
  }
}

function pauseListeningForSecurity(){
  try{
    const player = document.getElementById("audioPlayer");
    if(player && !player.paused) player.pause();
  }catch(_){}
}

function pauseExamProtection(reason){
  if(!examProtectionActive) return;

  examProtectionViolationCount++;
  examProtectionPaused = true;
  pauseListeningForSecurity();

  const { overlay } = ensureExamProtectionUi();
  const reasonBox = overlay ? overlay.querySelector("#examSecurityReason") : null;
  if(reasonBox){
    reasonBox.textContent = reason || "For security, the test content is hidden.";
  }

  document.body.classList.add("exam-security-paused");
  if(overlay) overlay.style.display = "flex";
}

function resumeExamProtection(){
  if(!examProtectionActive) return;
  if(document.hidden || !document.hasFocus()) return;

  examProtectionPaused = false;
  document.body.classList.remove("exam-security-paused");
  const overlay = document.getElementById("examSecurityOverlay");
  if(overlay) overlay.style.display = "none";
}

function isBlockedExamShortcut(e){
  const key = String(e.key || "").toLowerCase();
  const ctrlOrMeta = e.ctrlKey || e.metaKey;

  if(e.key === "PrintScreen" || e.key === "F12") return true;

  // Print, save page, view source, copy/cut, common DevTools shortcuts.
  if(ctrlOrMeta && ["p", "s", "u", "c", "x"].includes(key)) return true;
  if(ctrlOrMeta && e.shiftKey && ["i", "j", "c", "s"].includes(key)) return true;

  return false;
}

function bindExamProtectionHandlers(){
  if(examProtectionHandlersBound) return;
  examProtectionHandlersBound = true;

  document.addEventListener("contextmenu", e => {
    if(examProtectionActive) e.preventDefault();
  }, true);

  document.addEventListener("copy", e => {
    if(examProtectionActive) e.preventDefault();
  }, true);

  document.addEventListener("cut", e => {
    if(examProtectionActive) e.preventDefault();
  }, true);

  document.addEventListener("dragstart", e => {
    if(examProtectionActive) e.preventDefault();
  }, true);

  document.addEventListener("selectstart", e => {
    if(examProtectionActive && !e.target.closest("input, textarea")) e.preventDefault();
  }, true);

  document.addEventListener("keydown", e => {
    if(!examProtectionActive) return;
    if(isBlockedExamShortcut(e)){
      e.preventDefault();
      e.stopPropagation();
      if(e.key === "PrintScreen"){
        pauseExamProtection("Screenshot attempt detected. Test content has been hidden.");
      }
    }
  }, true);

  document.addEventListener("keyup", e => {
    if(!examProtectionActive) return;
    if(e.key === "PrintScreen"){
      e.preventDefault();
      pauseExamProtection("Screenshot attempt detected. Test content has been hidden.");
      try{
        if(navigator.clipboard && navigator.clipboard.writeText){
          navigator.clipboard.writeText("Miraisen JFT Mock Test — screenshot disabled during test.").catch(()=>{});
        }
      }catch(_){}
    }
  }, true);

  document.addEventListener("visibilitychange", () => {
    if(!examProtectionActive) return;
    if(document.hidden){
      pauseExamProtection("You left the test tab/app. Test content has been hidden.");
    }
  });

  window.addEventListener("blur", () => {
    if(!examProtectionActive) return;
    setTimeout(() => {
      if(examProtectionActive && !document.hasFocus()){
        pauseExamProtection("The test window lost focus. Test content has been hidden.");
      }
    }, 80);
  });

  window.addEventListener("beforeprint", () => {
    if(examProtectionActive){
      pauseExamProtection("Printing is disabled during the Mock Test.");
    }
  });

  // Block page-initiated screen sharing/capture requests while the exam is active.
  try{
    if(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function"){
      const nativeGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = function(...args){
        if(examProtectionActive){
          return Promise.reject(new DOMException("Screen capture is disabled during the Mock Test.", "NotAllowedError"));
        }
        return nativeGetDisplayMedia(...args);
      };
    }
  }catch(_){}
}

function startExamProtection(user){
  examProtectionEmail = String(user?.email || "Approved Candidate");
  examProtectionActive = true;
  examProtectionPaused = false;

  ensureExamProtectionUi();
  buildExamWatermark(examProtectionEmail);
  bindExamProtectionHandlers();

  document.body.classList.add("exam-security-active");
  document.body.classList.remove("exam-security-paused");

  const sessionEmail = document.getElementById("sessionUserEmail");
  if(sessionEmail) sessionEmail.textContent = examProtectionEmail;

  const overlay = document.getElementById("examSecurityOverlay");
  if(overlay) overlay.style.display = "none";
}

function stopExamProtection(){
  examProtectionActive = false;
  examProtectionPaused = false;
  document.body.classList.remove("exam-security-active", "exam-security-paused");

  const overlay = document.getElementById("examSecurityOverlay");
  if(overlay) overlay.style.display = "none";

  const watermark = document.getElementById("examWatermark");
  if(watermark) watermark.style.display = "none";
}


// Listening audio control
let audioPlayCounts = {};
let audioCurrentKey = null;
let audioIsPlayingAttempt = false;
let audioPlayingNow = false;

function setNavigationLock(lock){
  audioPlayingNow = lock;

  document.querySelectorAll("#palette .qbtn").forEach(item => {
    item.disabled = lock || submitted || getSectionName() === "Listening";
  });
  document.getElementById("nextBtn").disabled = lock || submitted;
  document.querySelector(".finish").disabled = lock || submitted;
  document.getElementById("backBtn").disabled = !canGoBack();
}





// Convert question text to a stable form so small spacing / punctuation
// differences do not break the Nepali translation.
function normalizeLanguageText(text){
  return String(text || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/？/g, "?")
    .replace(/\?+/g, "?");
}

function getLanguageNepali(text){
  const key = normalizeLanguageText(text);

  const translations = {
    "Look at the information and answer the following questions": "तल दिइएको जानकारी हेरेर प्रश्नहरूको उत्तर दिनुहोस्।",
    "Read the Passage and Answer the Following Questions": "अनुच्छेद पढेर तलका प्रश्नहरूको उत्तर दिनुहोस्।",
    "Read the passage and answer the following questions.": "अनुच्छेद पढेर तलका प्रश्नहरूको उत्तर दिनुहोस्।",
    "Look at the illustration and choose the correct word": "चित्र हेरेर सही शब्द छान्नुहोस्।",
    "Look at the illustration and choose the correct word.": "चित्र हेरेर सही शब्द छान्नुहोस्।",
    "Read the sentence and choose the word that fits in ( ) the most.": "वाक्य पढेर खाली ठाउँमा सबैभन्दा मिल्ने शब्द छान्नुहोस्।",
    "Read the sentance and choose the word that fits in( )the most.": "वाक्य पढेर खाली ठाउँमा सबैभन्दा मिल्ने शब्द छान्नुहोस्।",
    "Read the sentance and choose the kanji that fits in( )the most.": "वाक्य पढेर खाली ठाउँमा सबैभन्दा मिल्ने कान्जी छान्नुहोस्।",
    "How do you write the underlined kanji word in hiragana?": "रेखाङ्कित कान्जी शब्दलाई हिरागानामा कसरी लेखिन्छ?",
    "How do you write the underlined hiragana word in kanji?": "रेखाङ्कित हिरागाना शब्दलाई कान्जीमा कसरी लेखिन्छ?",
    "Read the dialog and choose the phrase that fits the most.": "संवाद पढेर सबैभन्दा मिल्ने वाक्यांश छान्नुहोस्।",
    "Choose the correct one.": "सही विकल्प छान्नुहोस्।",


    "Listen to the conversation and choose the correct answer. A company employee is talking in the cafe with a staff member who is leaving the company. What will the man drink?": "संवाद सुनेर सही उत्तर छान्नुहोस्। कम्पनीको क्याफेमा कम्पनी छोड्दै गरेको कर्मचारीसँग कुरा भइरहेको छ। पुरुषले के पिउनेछ?",
    "A company employee is calling the company to explain why he will be late. Why will the man be late?": "कम्पनीको कर्मचारीले आफू किन ढिला हुने हो भनेर कम्पनीमा फोन गरेर बताइरहेको छ। पुरुष किन ढिला हुनेछ?",
    "Listen to the conversation and choose the correct answer. What will the women borrow?": "संवाद सुनेर सही उत्तर छान्नुहोस्। महिलाले के सापटी लिनेछिन्?",
    "Listen to the conversation between a customer sending a package at a convenience store and the store staff. When will the parcel delever?": "कन्भिनियन्स स्टोरमा पार्सल पठाउन आएको ग्राहक र स्टाफबीचको संवाद सुन्नुहोस्। पार्सल कहिले पुग्नेछ?",
    "Kumaru-san is asking Emi-san where it would be better to buy a mobile phone. Where will Emi-san buy the mobile phone?": "कुमारु-सानले एमी-सानलाई मोबाइल फोन कहाँबाट किन्दा राम्रो हुन्छ भनेर सोधिरहेका छन्। एमी-सानले मोबाइल फोन कहाँबाट किन्नेछिन्?",
    "What will the woman bring?": "महिलाले के ल्याउनेछिन्?",

    "Listen to the conversation between a passenger and a station staff member. (a) What time will the passenger take the train? (b) Which platform will the passenger board the train from?": "यात्री र स्टेशन कर्मचारीबीचको संवाद सुन्नुहोस्।<br>(a) यात्रीले कति बजेको ट्रेन चढ्नेछ?<br>(b) यात्रीले कुन प्लेटफर्मबाट ट्रेन चढ्नेछ?",
    "You will hear a doctor explaining the medicine and giving advice to a patient. Listen to the conversation and answer the questions below.. (a) How many will he take? (b) What advice does the doctor give the patient?": "डाक्टरले बिरामीलाई औषधिबारे व्याख्या गर्दै सल्लाह दिएको संवाद सुन्नुहोस्।<br>(a) उसले कति वटा औषधि खानेछ?<br>(b) डाक्टरले बिरामीलाई के सल्लाह दिन्छ?",
    "You will hear a company officer explaining what to do during an earthquake. Listen to the conversation and answer the questions below. (a) What should do during an earthquake? (b) What should you do after the earthquake stops?": "कम्पनीका अधिकारीले भूकम्पको बेला के गर्ने भनेर व्याख्या गरेको सुन्नुहोस्।<br>(a) भूकम्प आउँदा के गर्नुपर्छ?<br>(b) भूकम्प रोकिएपछि के गर्नुपर्छ?"
  };

  return translations[key] || "";
}

function getEnglishTranslationPairs(q){
  return [...new Set([q.instruction, q.subtitle, q.question].map(normalizeLanguageText).filter(Boolean))]
    .map(english => ({english, nepali: getLanguageNepali(english)}))
    .filter(pair => pair.nepali);
}



function languageTextToHtml(text){
  return String(text || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
    .replace(/\n/g, "<br>");
}

function stripHtml(text){
  return String(text || "").replace(/<[^>]*>/g, "");
}


// Magarimas contains 16 vocabulary, 12 expression, 9 listening and 6 reading groups.
const SECTION_RANGES = [
  {start: 0, end: 16, name: "Script and Vocabulary"},
  {start: 16, end: 28, name: "Conversation and Expression"},
  {start: 28, end: 37, name: "Listening"},
  {start: 37, end: questions.length, name: "Reading"}
];
function getSection(index = currentQuestion){
  return SECTION_RANGES.find(range => index >= range.start && index < range.end);
}
function getSectionName(index = currentQuestion){ return getSection(index).name; }
function getSectionStart(){ return getSection().start; }
function getSectionEnd(index = currentQuestion){ return getSection(index).end; }
function getSectionQuestionNumber(){ return currentQuestion - getSectionStart() + 1; }
function updateSectionHighlight(){
  document.querySelectorAll(".sec").forEach((sec, index) => {
    sec.classList.toggle("activeSec", SECTION_RANGES[index] === getSection());
  });
}



function loadQuestion(){
  const q = questions[currentQuestion];
  document.querySelector(".content").classList.toggle("reading-content", getSectionName() === "Reading");

  document.getElementById("questionInfo").innerHTML =
    `<b>Question: ${getSectionQuestionNumber()}</b><br><b>Section: ${getSectionName()}</b>`;

  let html = "";

  if(q.instruction){
    html += `<div class="instruction">${q.instruction}</div>`;
  }

  if(q.subtitle){
    html += `<div class="subtitle">${q.subtitle}</div>`;
  }

  // Normal question: show main question here
  if(q.question && q.type !== "dialog" && q.type !== "double"){
    html += `<div class="mainQuestion">${q.question}</div>`;
  }

  // Double question: show instruction/title only here
  if(q.type === "double" && q.question){
    html += `<div class="instruction">${q.question}</div>`;
  }

  document.getElementById("questionText").innerHTML = html;

  const imgBox = document.querySelector(".image");
  const img = document.getElementById("questionImage");

  if(q.image && q.type !== "dialog"){
    img.src = q.image;
    imgBox.style.display = "block";
  }else{
    img.src = "";
    imgBox.style.display = "none";
  }

  const audioBox = document.getElementById("audioBox");
  const audioPlayer = document.getElementById("audioPlayer");
  const audioSource = document.getElementById("audioSource");

  if(q.audio){
    audioCurrentKey = String(currentQuestion);
    audioIsPlayingAttempt = false;
    playButton.textContent = "▶ Play Audio";
    setNavigationLock(false);

    audioPlayer.pause();
    audioPlayer.currentTime = 0;
    audioSource.src = q.audio;
    audioPlayer.load();
    audioBox.style.display = "block";

    const oldMsg = document.getElementById("audioLimitMsg");
    if(oldMsg) oldMsg.remove();

    const played = audioPlayCounts[audioCurrentKey] || 0;

    if(played >= 2){
      audioPlayer.controls = false;
      playButton.hidden = true;

      const msg = document.createElement("div");
      msg.id = "audioLimitMsg";
      msg.innerHTML = "<b style='color:red;font-size:16px;'>Audio can be played only 2 times.</b>";
      audioBox.appendChild(msg);
    }else{
      audioPlayer.controls = false;
      playButton.hidden = false;

      const msg = document.createElement("div");
      msg.id = "audioLimitMsg";
      msg.innerHTML = "<span style='font-size:14px;color:#555;'>Audio plays left: " + (2 - played) + "</span>";
      audioBox.appendChild(msg);
    }

  }else{
    audioCurrentKey = null;
    audioIsPlayingAttempt = false;
    setNavigationLock(false);

    audioPlayer.pause();
    audioSource.src = "";
    audioPlayer.load();
    audioBox.style.display = "none";

    const oldMsg = document.getElementById("audioLimitMsg");
    if(oldMsg) oldMsg.remove();
  }

  const speakerBox = document.getElementById("speakerBox");
  const speakerImg = document.getElementById("speakerImg");

  if(q.speakerImage){
    speakerImg.src = q.speakerImage;
    speakerBox.style.display = "block";
  }else{
    speakerImg.src = "";
    speakerBox.style.display = "none";
  }

  if(q.type === "dialog"){
    loadDialogQuestion(q);
  }else if(q.type === "double"){
    loadDoubleQuestion(q);
  }else{
    loadSingleQuestion(q);
  }

  updateSectionHighlight();
  renderQuestionProgress();
  document.getElementById("flagBtn").setAttribute("aria-pressed", String(flaggedQuestions.has(currentQuestion)));
  document.getElementById("backBtn").disabled = !canGoBack();
}

function loadSingleQuestion(q){
  const container = document.getElementById("optionContainer");
  container.innerHTML = "";

  const hasImageOptions = q.options.some(item => typeof item === "object" && item.image);

  if(hasImageOptions){
    container.className = "imageOptions";
  }else{
    container.className = "";
  }

  q.options.forEach((item, index) => {
    const option = document.createElement("div");
    option.className = hasImageOptions ? "option imageOption" : "option";

    if(typeof item === "string"){
      option.innerText = item;
    }else{
      if(item.image){
        option.innerHTML += `<img src="${item.image}" alt="">`;
      }

      if(item.text){
        option.innerHTML += `<div style="text-align:center;">${item.text}</div>`;
      }
    }

    bindAnswerOption(option, index);

    container.appendChild(option);
  });
}

function loadDialogQuestion(q){
  const container = document.getElementById("optionContainer");
  container.innerHTML = "";
  container.className = "";

  const dialogWrap = document.createElement("div");
  dialogWrap.className = "dialogWrap";

  const dialogText = document.createElement("div");
  dialogText.className = "dialogText";
  dialogText.innerHTML = q.dialog || "";
  dialogText.style.whiteSpace = "pre-line";
  dialogText.style.lineHeight = "1.4";
  dialogWrap.appendChild(dialogText);

  if(q.sideImage){
    const sideImg = document.createElement("img");
    sideImg.className = "dialogImage";
    sideImg.src = q.sideImage;
    sideImg.alt = "";
    dialogWrap.appendChild(sideImg);
  }

  container.appendChild(dialogWrap);

  q.options.forEach((item, index) => {
    const option = document.createElement("div");
    option.className = "option";

    if(typeof item === "string"){
      option.innerText = item;
    }else{
      if(item.image){
        option.innerHTML += `<img src="${item.image}" alt="">`;
      }

      if(item.text){
        option.innerHTML += `<div style="text-align:center;">${item.text}</div>`;
      }
    }

    bindAnswerOption(option, index);

    container.appendChild(option);
  });
}

function loadDoubleQuestion(q){
  const container = document.getElementById("optionContainer");
  container.innerHTML = "";
  container.className = "";

  if(!userAnswers[currentQuestion]){
    userAnswers[currentQuestion] = {};
  }

  // Passage appears under "Your Language" and above (a)
  // Reading passage font-size is controlled here.
  if(q.passage){
    const passageBox = document.createElement("div");
    passageBox.className = "readingPassage";
    passageBox.style.fontSize = "24px";
    passageBox.style.lineHeight = "1.7";
    passageBox.style.fontWeight = "500";
    passageBox.style.marginBottom = "20px";
    passageBox.style.whiteSpace = "pre-wrap";
    passageBox.style.textAlign = "left";
    passageBox.innerHTML = q.passage;
    container.appendChild(passageBox);
  }

  q.parts.forEach((part, partIndex) => {
    const partBox = document.createElement("div");
    partBox.className = "partBox";

    const title = document.createElement("div");
    title.className = "partTitle";
    title.innerHTML = part.title || part.question || "";
    partBox.appendChild(title);

    const row = document.createElement("div");
    const hasImageOption = part.options.some(item => typeof item === "object" && item.image);

    if(hasImageOption){
      row.className = "doubleOptionRow";
    }else{
      row.className = "doubleOptionRow verticalOptions";
    }

    part.options.forEach((item, optionIndex) => {
      const option = document.createElement("div");
      option.className = "option doubleOption";

      if(typeof item === "string"){
        option.innerHTML = item;
      }else{
        if(item.image){
          option.innerHTML += `<img src="${item.image}" alt="">`;
        }

        if(item.text){
          option.innerHTML += `<div style="text-align:center;">${item.text}</div>`;
        }
      }

      bindAnswerOption(option, optionIndex, partIndex);

      row.appendChild(option);
    });

    partBox.appendChild(row);
    container.appendChild(partBox);
  });
}

// Selection changes do not reload the question or reset listening audio.
function hasQuestionAnswer(questionIndex){
  const answer = userAnswers[questionIndex];
  const question = questions[questionIndex];
  if(!question) return false;
  if(question.type === "double"){
    return question.parts.some((part, partIndex) =>
      answer?.[partIndex] !== undefined && answer?.[partIndex] !== null
    );
  }
  return answer !== undefined && answer !== null;
}

function updateAnsweredPalette(){
  const start = getSectionStart();
  document.querySelectorAll("#palette .qbtn").forEach((button, offset) => {
    button.classList.toggle("answered", hasQuestionAnswer(start + offset));
  });
}

function bindAnswerOption(option, optionIndex, partIndex){
  const questionIndex = currentQuestion;
  const getSelected = () => partIndex === undefined
    ? userAnswers[questionIndex]
    : userAnswers[questionIndex]?.[partIndex];

  option.classList.toggle("selected", getSelected() === optionIndex);

  option.onclick = function(){
    if(submitted || examProtectionPaused || !secureAttemptId || questionIndex !== currentQuestion) return;

    const wasSelected = getSelected() === optionIndex;

    if(partIndex === undefined){
      if(wasSelected){
        delete userAnswers[questionIndex];
      }else{
        userAnswers[questionIndex] = optionIndex;
      }
    }else{
      userAnswers[questionIndex] ??= {};
      if(wasSelected){
        delete userAnswers[questionIndex][partIndex];
        if(!Object.keys(userAnswers[questionIndex]).length){
          delete userAnswers[questionIndex];
        }
      }else{
        userAnswers[questionIndex][partIndex] = optionIndex;
      }
    }

    // Only update options within this answer group (important for double questions).
    for(const sibling of option.parentElement.children){
      if(sibling.classList.contains("option")){
        sibling.classList.remove("selected");
      }
    }
    option.classList.toggle("selected", !wasSelected);
    updateAnsweredPalette();
  };
}

function renderQuestionProgress(){
  const palette = document.getElementById("palette");
  palette.replaceChildren();
  for (let index = getSectionStart(); index < getSectionEnd(); index++) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "qbtn";
    item.disabled = audioPlayingNow || submitted || getSectionName() === "Listening";
    item.addEventListener("click", () => {
      if (item.disabled || navigationBlocked() || index === currentQuestion ||
          index < getSectionStart() || index >= getSectionEnd()) return;

      goToQuestion(index);
      palette.querySelector('[aria-current="step"]')?.focus({ preventScroll: true });
    });
    item.textContent = index - getSectionStart() + 1;
    item.classList.toggle("flagged", flaggedQuestions.has(index));
    const answer = userAnswers[index];
    const hasAnswer = questions[index].type === "double"
      ? questions[index].parts.some((part, partIndex) => answer?.[partIndex] !== undefined)
      : answer !== undefined;
    if (hasAnswer) {
      item.classList.add("answered");
    }
    if (index === currentQuestion) {
      item.classList.add("active");
      item.setAttribute("aria-current", "step");
    }
    palette.appendChild(item);
  }
}



function getResultGrade(score){
  if(score >= 200) return "A2(2)";
  if(score >= 175) return "A2(1)";
  if(score >= 145) return "A1";
  return "*";
}
function getServerScore(){
  const value = secureSubmitResult?.score;
  return value !== undefined && value !== null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}
function getSectionPercentages(){
  return SECTION_RANGES.map(({start,end,name}) => {
    let correct=0, total=0, known=0;
    for(let index=start;index<end;index++){
      const q=questions[index];
      (q.parts || [q]).forEach((part,partIndex)=>{
        total++;
        if(!Number.isInteger(part.answer) || !part.options[part.answer]) return;
        known++;
        const selected=q.type==="double"?userAnswers[index]?.[partIndex]:userAnswers[index];
        if(selected===part.answer) correct++;
      });
    }
    return {name,percentage:known===total && total ? Math.round(correct/total*100) : null};
  });
}
function getGradeSummary(){
  const score=getServerScore();
  const grade=score===null?"Unavailable":getResultGrade(score);
  return `<b>Result:</b> <span style="font-size:30px;font-weight:bold;color:${grade==="*"?"red":grade==="Unavailable"?"#666":"green"}">${grade}</span>
    <dl class="result-section-percentages">${getSectionPercentages().map(({name,percentage})=>`<div><dt>${name}</dt><dd>${percentage===null?"—":percentage+"%"}</dd></div>`).join("")}</dl>`;
}
async function submitTest(){
  if(submitted) return;
  closeSubmitConfirm();

  if(!window.jftSecurity || !secureAttemptId){
    alert("Security service is not ready. Please refresh the page and log in again.");
    return;
  }

  submitted = true;
  setNavigationLock(true);
  document.getElementById("audioPlayer").pause();

  // Normalize unanswered values to null before local grading / Firestore save.
  const answersForServer = questions.map((q, index) => {
    if(q.type === "double"){
      return q.parts.map((part, partIndex) => {
        if(!userAnswers[index] || userAnswers[index][partIndex] === undefined){
          return null;
        }
        return userAnswers[index][partIndex];
      });
    }

    return userAnswers[index] === undefined ? null : userAnswers[index];
  });

  try{
    const result = await window.jftSecurity.submitAttempt({
      attemptId: secureAttemptId,
      testId: MOCK_TEST_ID,
      answers: answersForServer
    });

    secureSubmitResult = result;

    // The grading module returns correct answers only AFTER the attempt is submitted.
    // We insert them into memory so the existing feedback screen can work.
    if(Array.isArray(result.correctAnswers)){
      result.correctAnswers.forEach((answer, index) => {
        const q = questions[index];
        if(!q) return;

        if(q.type === "double" && Array.isArray(answer)){
          q.parts.forEach((part, partIndex) => {
            part.answer = answer[partIndex];
          });
        }else{
          q.answer = answer;
        }
      });
    }

    const finalScore = getServerScore();
    document.getElementById("scoreText").innerHTML = `<b>Score:</b> ${finalScore===null?"Unavailable":finalScore+" / 250"}`;
    for(const id of ["correctText","wrongText","unansweredText"]) document.getElementById(id)?.remove();
    document.getElementById("percentText").innerHTML = getGradeSummary();
    document.getElementById("nextSectionConfirmBox")?.remove();
    closeLanguage1();

    if(timerIntervalId){
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }

    // Hide Test Screen
    const top = document.querySelector(".top");
    const green = document.querySelector(".green");
    const main = document.querySelector(".main");
    const footer = document.querySelector(".footer");
    if(top) top.style.display = "none";
    if(green) green.style.display = "none";
    if(main) main.style.display = "none";
    if(footer) footer.style.display = "none";

    // Stop exam protection before showing the result.
    // Mobile browsers / Android WebView can fire blur/visibility events
    // while switching UI state, so keeping exam protection active here
    // can cover the result page with the security overlay.
    stopExamProtection();

    document.body.classList.remove(
      "exam-security-active",
      "exam-security-paused"
    );

    const securityOverlay = document.getElementById("examSecurityOverlay");
    if(securityOverlay){
      securityOverlay.style.display = "none";
      securityOverlay.style.visibility = "hidden";
      securityOverlay.style.pointerEvents = "none";
    }

    const watermark = document.getElementById("examWatermark");
    if(watermark){
      watermark.style.display = "none";
      watermark.style.visibility = "hidden";
    }

    // Show Result Screen
    const resultPage = document.getElementById("resultPage");
    if(resultPage){
      resultPage.style.setProperty("display", "block", "important");
      resultPage.style.setProperty("visibility", "visible", "important");
      resultPage.style.setProperty("opacity", "1", "important");
      resultPage.style.setProperty("position", "relative", "important");
      resultPage.style.setProperty("z-index", "100000", "important");
      resultPage.style.width = "100%";
      resultPage.style.minHeight = "100vh";
      resultPage.style.height = "auto";
      resultPage.style.overflow = "visible";
    }

    // Make sure the mobile page itself can scroll to the result.
    document.documentElement.style.overflowY = "auto";
    document.body.style.overflowY = "auto";
    document.body.style.height = "auto";
    document.body.style.minHeight = "100vh";

    // Mobile-safe scroll to the top of the result page.
    try{
      window.scrollTo(0, 0);
      if(resultPage){
        resultPage.scrollIntoView({ block: "start", inline: "nearest" });
      }
    }catch(_){}

    setNavigationLock(false);
    setupResultFinishButton();
  }catch(error){
    console.error("Secure submission failed:", error);
    submitted = false;
    setNavigationLock(false);
    alert("Test submit हुन सकेन। Internet/Firebase connection जाँच गरेर फेरि Finish थिच्नुहोस्।\n\n" + (error.message || error));
  }
}

function closeResult(){
  document.getElementById("resultBox").style.display = "none";
}

function openLanguage1(){
  if(!secureAttemptId || submitted || examProtectionPaused) return;
  const pairs = getEnglishTranslationPairs(questions[currentQuestion]);
  const modal = document.getElementById("langModal1");
  modal.querySelector("table").innerHTML = pairs.length
    ? pairs.map(pair => `<tr><td><b>English</b></td><td>${languageTextToHtml(pair.english)}</td></tr><tr><td><b>Nepali</b></td><td>${languageTextToHtml(pair.nepali)}</td></tr>`).join("")
    : '<tr><td colspan="2">यस प्रश्नमा अनुवाद गर्नुपर्ने अंग्रेजी निर्देशन छैन। मूल प्रश्न यथावत् छ।</td></tr>';
  modal.style.display = "block";
}



function closeLanguage1(){
  document.getElementById("langModal1").style.display = "none";
}

// =========================================================
// SECTION CHANGE CONFIRMATION
// Section ko last question bata Next thichda confirmation dekhaucha.
// YES = next section, NO = same section ko last question ma basne.
// =========================================================
function showNextSectionConfirm(nextIndex){
  const oldBox = document.getElementById("nextSectionConfirmBox");
  if(oldBox) oldBox.remove();

  const overlay = document.createElement("div");
  overlay.id = "nextSectionConfirmBox";
  overlay.style.cssText = `
    position:fixed;
    inset:0;
    width:100%;
    height:100%;
    background:rgba(0,0,0,0.55);
    display:flex;
    align-items:center;
    justify-content:center;
    z-index:99999;
    padding:16px;
    box-sizing:border-box;
  `;

  const currentSection = getSectionName();
  const nextSection = getSectionName(nextIndex);

  overlay.innerHTML = `
    <div style="
      width:90%;
      max-width:440px;
      background:#fff;
      border-radius:12px;
      padding:28px 24px;
      text-align:center;
      box-shadow:0 8px 30px rgba(0,0,0,0.35);
      font-family:Arial, Helvetica, sans-serif;
    ">
      <div style="font-size:20px;font-weight:700;margin-bottom:12px;">
        Finish Section
      </div>
      <div style="font-size:17px;line-height:1.6;margin-bottom:8px;">
        <b>${currentSection}</b> section सक्ने हो? पुष्टि गरेपछि यो section मा फर्कन मिल्दैन।
      </div>
      <div style="font-size:18px;line-height:1.6;margin-bottom:24px;">
        के तपाईं अर्को section <b>${nextSection}</b> मा जान चाहनुहुन्छ?
      </div>
      <div style="display:flex;justify-content:center;gap:14px;flex-wrap:wrap;">
        <button id="nextSectionYes" type="button" style="
          min-width:120px;
          padding:11px 28px;
          background:#5b922b;
          color:#fff;
          border:none;
          border-radius:6px;
          font-size:16px;
          font-weight:700;
          cursor:pointer;
        ">Finish Section</button>
        <button id="nextSectionNo" type="button" style="
          min-width:120px;
          padding:11px 28px;
          background:#d9534f;
          color:#fff;
          border:none;
          border-radius:6px;
          font-size:16px;
          font-weight:700;
          cursor:pointer;
        ">No</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  document.getElementById("nextSectionYes").onclick = function(){
    overlay.remove();
    goToQuestion(nextIndex);
  };

  document.getElementById("nextSectionNo").onclick = function(){
    overlay.remove();
  };
}

function canGoBack(){
  return !submitted && !audioPlayingNow && getSectionName() !== "Listening" &&
    currentQuestion > getSectionStart();
}

function navigationBlocked(){
  return !secureAttemptId || examProtectionPaused || audioPlayingNow || submitted || document.getElementById("nextSectionConfirmBox") ||
    document.getElementById("submitConfirmBox").style.display === "block" ||
    document.getElementById("langModal1").style.display === "block";
}

function goToQuestion(index){
  currentQuestion = index;
  loadQuestion();
  document.querySelector(".content").scrollTop = 0;
}

function finishSection(){
  if (navigationBlocked()) return;

  const nextIndex = getSectionEnd();
  if (nextIndex === questions.length) {
    openSubmitConfirm();
  } else {
    showNextSectionConfirm(nextIndex);
  }
}

document.getElementById("nextBtn").onclick = () => {
  if (navigationBlocked()) return;

  if (currentQuestion + 1 === getSectionEnd()) {
    finishSection();
  } else {
    goToQuestion(currentQuestion + 1);
  }
};

document.getElementById("backBtn").onclick = () => {
  if (!navigationBlocked() && canGoBack()) {
    goToQuestion(currentQuestion - 1);
  }
};

document.querySelector(".finish").onclick = finishSection;
document.getElementById("flagBtn").onclick = () => {
  if(submitted || examProtectionPaused || !secureAttemptId) return;
  if(flaggedQuestions.has(currentQuestion)) flaggedQuestions.delete(currentQuestion);
  else flaggedQuestions.add(currentQuestion);
  document.getElementById("flagBtn").setAttribute("aria-pressed", String(flaggedQuestions.has(currentQuestion)));
  renderQuestionProgress();
};

function openSubmitConfirm(){
  const box = document.getElementById("submitConfirmBox");
  if(box){
    box.style.display = "block";
  }else{
    submitTest();
  }
}

function closeSubmitConfirm(){
  const box = document.getElementById("submitConfirmBox");
  if(box){
    box.style.display = "none";
  }
}


function updateTimer(){
  if(submitted || !deadline) return;
  totalSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  document.getElementById("time").innerText =
    String(minutes).padStart(2,"0") + ":" + String(seconds).padStart(2,"0");
  if(totalSeconds === 0){ clearInterval(timerIntervalId); timerIntervalId = null; submitTest(); }
}



// Audio play limit + full lock while playing
const limitedAudioPlayer = document.getElementById("audioPlayer");
const playButton = document.getElementById("playAudioBtn");
playButton.onclick = async () => {
  if(submitted || examProtectionPaused || !secureAttemptId || audioCurrentKey === null || audioPlayingNow || ((audioPlayCounts[audioCurrentKey] || 0) >= 2 && !audioIsPlayingAttempt)) return;
  try { 
    if(!audioIsPlayingAttempt) limitedAudioPlayer.currentTime = 0;
    await limitedAudioPlayer.play();
  } catch(e) {
    setNavigationLock(false);
    const msg = document.getElementById("audioLimitMsg");
    if(msg) msg.textContent = "Audio could not be played. Please try again.";
  }
};

limitedAudioPlayer.addEventListener("play", function(){
  if(audioCurrentKey === null) return;

  const played = audioPlayCounts[audioCurrentKey] || 0;

  if(played >= 2 && !audioIsPlayingAttempt){
    limitedAudioPlayer.pause();
    limitedAudioPlayer.currentTime = 0;
    limitedAudioPlayer.controls = false;
  playButton.hidden = true;
    setNavigationLock(false);
    alert("Audio can be played only 2 times.");
    return;
  }

  // Lock navigation and hide audio controls while audio is playing.
  // This stops students from pausing, replaying, seeking, or pressing buttons.
  setNavigationLock(true);
  limitedAudioPlayer.controls = false;
  playButton.hidden = true;

  if(!audioIsPlayingAttempt){
    audioPlayCounts[audioCurrentKey] = played + 1;
    audioIsPlayingAttempt = true;

    const msg = document.getElementById("audioLimitMsg");
    if(msg){
      const left = 2 - audioPlayCounts[audioCurrentKey];
      msg.innerHTML = "<b style='color:#333;font-size:15px;'>Audio is playing. Please wait...</b><br><span style='font-size:14px;color:#555;'>Audio plays left after this: " + left + "</span>";
    }
  }
});

limitedAudioPlayer.addEventListener("ended", function(){
  audioIsPlayingAttempt = false;
  playButton.textContent = "▶ Play Audio";
  setNavigationLock(false);

  if(audioCurrentKey === null) return;

  const played = audioPlayCounts[audioCurrentKey] || 0;
  const msg = document.getElementById("audioLimitMsg");

  if(played >= 2){
    limitedAudioPlayer.controls = false;
  playButton.hidden = true;
    if(msg){
      msg.innerHTML = "<b style='color:red;font-size:16px;'>Audio can be played only 2 times.</b>";
    }
  }else{
    limitedAudioPlayer.controls = false;
    playButton.hidden = false;
    if(msg){
      msg.innerHTML = "<span style='font-size:14px;color:#555;'>Audio plays left: " + (2 - played) + "</span>";
    }
  }
});

limitedAudioPlayer.addEventListener("error", function(){
  if(audioCurrentKey === null || submitted) return;
  audioIsPlayingAttempt = false;
  setNavigationLock(false);
  limitedAudioPlayer.controls = false;
  playButton.hidden = true;
  const msg = document.getElementById("audioLimitMsg");
  if(msg) msg.textContent = "Audio could not be loaded. You may continue.";
});

limitedAudioPlayer.addEventListener("pause", function(){
  if(submitted || audioCurrentKey === null || !audioIsPlayingAttempt || limitedAudioPlayer.ended) return;
  setNavigationLock(false);
  playButton.hidden = false;
  playButton.textContent = "Resume Audio";
});




// =========================================================
// FINAL FULL TEST FEEDBACK PAGE
// Submit Result -> Pass/Fail Result -> Finish -> All feedback
// This version shows every question item, including double parts.
// =========================================================

function setupResultFinishButton(){
  const resultPage = document.getElementById("resultPage");
  if(!resultPage) return;

  // Avoid duplicate listener
  if(!resultPage.dataset.fullFeedbackHandler){
    resultPage.addEventListener("click", function(e){
      const btn = e.target.closest("button, input[type='button'], input[type='submit'], .finish, .resultFinishBtn");
      if(!btn) return;

      const text = ((btn.innerText || btn.value || btn.textContent || "") + " " + (btn.className || "")).toLowerCase();

      if(
        text.includes("finish") ||
        text.includes("exit") ||
        text.includes("done") ||
        text.includes("終了") ||
        text.includes("完了") ||
        btn.classList.contains("finish") ||
        btn.classList.contains("resultFinishBtn")
      ){
        e.preventDefault();
        e.stopPropagation();
        if(typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        showTestFeedbackPage();
        return false;
      }
    }, true);

    resultPage.dataset.fullFeedbackHandler = "1";
  }

  // Result page ma Finish button chaina bhane automatic add garne
  const hasFinishButton = Array.from(resultPage.querySelectorAll("button, input[type='button'], input[type='submit'], .finish, .resultFinishBtn"))
    .some(btn => {
      const text = ((btn.innerText || btn.value || btn.textContent || "") + " " + (btn.className || "")).toLowerCase();
      return text.includes("finish") || text.includes("exit") || text.includes("done") || text.includes("終了") || text.includes("完了") || btn.classList.contains("finish");
    });

  if(!hasFinishButton && !document.getElementById("resultFeedbackFinishBtn")){
    const wrap = document.createElement("div");
    wrap.style.textAlign = "center";
    wrap.style.margin = "25px 0";

    const btn = document.createElement("button");
    btn.id = "resultFeedbackFinishBtn";
    btn.className = "resultFinishBtn";
    btn.type = "button";
    btn.innerText = "Finish";
    btn.onclick = function(e){
      if(e) e.preventDefault();
      showTestFeedbackPage();
      return false;
    };

    wrap.appendChild(btn);
    resultPage.appendChild(wrap);
  }
}

function ensureFeedbackStyle(){
  let style = document.getElementById("feedbackPageStyle");
  if(style) style.remove();

  style = document.createElement("style");
  style.id = "feedbackPageStyle";
  style.innerHTML = `
    html, body{
      height:auto !important;
      min-height:100% !important;
      overflow-y:auto !important;
      overflow-x:auto !important;
      margin:0;
      padding:0;
    }

    body{
      background:#f4f4f4 !important;
      font-family:Arial, Helvetica, sans-serif;
      color:#000;
    }

    #feedbackPage{
      display:block !important;
      background:#f4f4f4;
      min-height:100vh;
      height:auto !important;
      overflow:visible !important;
      position:static !important;
      width:100%;
    }

    .feedback-top{
      background:#000;
      color:#fff;
      padding:10px 16px;
      display:flex;
      align-items:center;
      justify-content:space-between;
      position:sticky;
      top:0;
      z-index:50;
    }

    .feedback-top h2{
      margin:0;
      font-size:18px;
      font-weight:700;
    }

    .exit-test-btn,
    .resultFinishBtn{
      background:#ffdc95;
      color:#111;
      border:none;
      border-radius:4px;
      padding:9px 28px;
      font-weight:700;
      cursor:pointer;
      box-shadow:0 1px 2px rgba(0,0,0,0.25);
    }

    .feedback-green-line{
      height:18px;
      background:#5b922b;
    }

    .feedback-box{
      width:92%;
      margin:18px auto 35px;
      background:#fff;
      border:1px solid #cfcfcf;
      border-radius:12px 12px 0 0;
      overflow:visible !important;
      height:auto !important;
      max-height:none !important;
    }

    .feedback-title{
      background:#000;
      color:#fff;
      padding:13px 14px;
      font-weight:700;
      font-size:15px;
      border-radius:10px 10px 0 0;
    }

    .feedback-score-summary{
      display:flex;
      flex-wrap:wrap;
      gap:10px;
      padding:12px;
      background:#fff;
      border-bottom:1px solid #ddd;
      font-size:14px;
    }

    .feedback-score-summary span{
      display:inline-block;
      background:#f3f3f3;
      border:1px solid #ddd;
      border-radius:6px;
      padding:7px 10px;
      font-weight:700;
    }

    .feedback-note{
      padding:8px 12px 12px;
      font-size:13px;
      color:#333;
      border-bottom:1px solid #ddd;
    }

    .feedback-table-wrap{
      width:100%;
      overflow-x:auto !important;
      overflow-y:visible !important;
      height:auto !important;
      max-height:none !important;
      background:#fff;
    }

    .feedback-table{
      width:100%;
      border-collapse:collapse;
      table-layout:fixed;
      background:#fff;
      height:auto !important;
    }

    .feedback-table thead{
      display:table-header-group !important;
    }

    .feedback-table tbody{
      display:table-row-group !important;
      height:auto !important;
      max-height:none !important;
      overflow:visible !important;
    }

    .feedback-table tr{
      display:table-row !important;
    }

    .feedback-table th,
    .feedback-table td{
      border:1px solid #d8d8d8;
      padding:12px 10px;
      vertical-align:middle;
      font-size:14px;
      line-height:1.45;
      word-break:break-word;
      background:#fff;
    }

    .feedback-table th{
      background:#efefef;
      text-align:center;
      font-weight:700;
    }

    .feedback-table th span,
    .feedback-table td span{
      font-size:11px;
      color:#000;
      font-weight:600;
    }

    .feedback-no-cell{
      width:6%;
      text-align:center;
      font-weight:700;
    }

    .feedback-section-cell{
      text-align:center;
      font-weight:700;
      width:13%;
    }

    .feedback-category-cell{
      width:21%;
    }

    .feedback-result-cell{
      text-align:center;
      width:8%;
      font-size:22px !important;
      font-weight:700;
    }

    .feedback-selected-cell{
      width:26%;
    }

    .feedback-correct-cell{
      width:26%;
    }

    .correct-mark{ color:green; }
    .wrong-mark{ color:blue; }

    .feedback-answer-img{
      width:100px;
      max-height:90px;
      object-fit:contain;
      display:block;
      margin:0 auto;
    }

    .feedback-unanswered{
      font-weight:700;
    }

    @media(max-width:768px){
      .feedback-box{ width:96%; margin:10px auto 25px; }
      .feedback-table{ min-width:900px; }
      .feedback-table th, .feedback-table td{ padding:10px 8px; font-size:13px; }
      .feedback-answer-img{ width:80px; }
    }
  `;
  document.head.appendChild(style);
}

function getFeedbackSectionLabel(index){
  if(getSectionName(index) === "Script and Vocabulary"){
    return "文字<br>と<br>語彙<br><span>Script<br>and<br>Vocabulary</span>";
  }
  if(getSectionName(index) === "Conversation and Expression"){
    return "会話<br>と<br>表現<br><span>Conversation<br>and<br>Expression</span>";
  }
  if(getSectionName(index) === "Listening"){
    return "聴解<br><span>Listening<br>Comprehension</span>";
  }
  return "読解<br><span>Reading<br>Comprehension</span>";
}

function getFeedbackCategoryLabel(q, index, partIndex){
  const section = getSectionName(index);
  if(section === "Script and Vocabulary"){
    const prompt = [q.instruction, q.question].join(" ").toLowerCase();
    if(prompt.includes("underlined kanji")) return "漢字の読み<br><span>Kanji Reading</span>";
    if(prompt.includes("kanji")) return "漢字の意味と用法<br><span>Kanji Meaning and Usage</span>";
    if(prompt.includes("illustration")) return "語の意味<br><span>Word Meaning</span>";
    return "語の用法<br><span>Word Usage</span>";
  }
  if(section === "Conversation and Expression") return q.section === "Grammar" ? "文法<br><span>Grammar</span>" : "表現<br><span>Expression</span>";
  if(section === "Listening") return "内容理解<br><span>Comprehending Content</span>";
  return "内容理解<br><span>Reading Comprehension</span>";
}



function getFeedbackAnswerHtml(options, index){
  if(index === undefined || index === null || index === ""){
    return `<span class="feedback-unanswered">未解答</span><br><span>Unanswered</span>`;
  }

  if(!options || !options[index]){
    return `<span class="feedback-unanswered">未解答</span><br><span>Unanswered</span>`;
  }

  const item = options[index];

  if(typeof item === "string"){
    return item;
  }

  let html = "";

  if(item.image){
    html += `<img src="${item.image}" class="feedback-answer-img" alt="">`;
  }

  if(item.text){
    html += `<div style="text-align:center;">${item.text}</div>`;
  }

  return html || "";
}

function getFeedbackRowsData(){
  const rows = [];
  let displayNo = 1;

  questions.forEach((q, index) => {
    if(q.type === "double" && q.parts){
      q.parts.forEach((part, partIndex) => {
        const selected = userAnswers[index] ? userAnswers[index][partIndex] : undefined;
        const isCorrect = Number.isInteger(part.answer) && part.options[part.answer] !== undefined ? selected === part.answer : null;
        rows.push({
          no: displayNo,
          section: getFeedbackSectionLabel(index),
          category: getFeedbackCategoryLabel(q, index, partIndex),
          result: isCorrect,
          selected: getFeedbackAnswerHtml(part.options, selected),
          correct: isCorrect===null?"Not provided":getFeedbackAnswerHtml(part.options, part.answer)
        });
        displayNo++;
      });
    }else{
      const selected = userAnswers[index];
      const isCorrect = Number.isInteger(q.answer) && q.options[q.answer] !== undefined ? selected === q.answer : null;
      rows.push({
        no: displayNo,
        section: getFeedbackSectionLabel(index),
        category: getFeedbackCategoryLabel(q, index, null),
        result: isCorrect,
        selected: getFeedbackAnswerHtml(q.options, selected),
        correct: isCorrect===null?"Not provided":getFeedbackAnswerHtml(q.options, q.answer)
      });
      displayNo++;
    }
  });

  return rows;
}

function getFeedbackRows(){
  const rows = getFeedbackRowsData();

  const sectionCounts = {};
  rows.forEach(row => {
    sectionCounts[row.section] = (sectionCounts[row.section] || 0) + 1;
  });

  const printedSections = {};
  let html = "";

  rows.forEach(row => {
    const showSection = !printedSections[row.section];
    printedSections[row.section] = true;

    html += `
      <tr>
        <td class="feedback-no-cell">${row.no}</td>
        ${showSection ? `<td class="feedback-section-cell" rowspan="${sectionCounts[row.section]}">${row.section}</td>` : ""}
        <td class="feedback-category-cell">${row.category}</td>
        <td class="feedback-result-cell ${row.result ? "correct-mark" : "wrong-mark"}">${row.result===null?"—":row.result?"○":"×"}</td>
        <td class="feedback-selected-cell">${row.selected}</td>
        <td class="feedback-correct-cell">${row.correct}</td>
      </tr>
    `;
  });

  return html;
}

function getFeedbackScoreSummaryHtml(){
  const score=getServerScore();
  const grade=score===null?"Unavailable":getResultGrade(score);
  return `<span>Score: ${score===null?"Unavailable":score+" / 250"}</span><span>Result: ${grade}</span>${getSectionPercentages().map(({name,percentage})=>`<span>${name}: ${percentage===null?"—":percentage+"%"}</span>`).join("")}`;
}

function showTestFeedbackPage(){
  ensureFeedbackStyle();

  const totalFeedbackRows = getFeedbackRowsData().length;

  // Full body replace gareko: yesle previous page ko fixed height/overflow problem hataucha.
  document.body.innerHTML = `
    <div id="feedbackPage">
      <div class="feedback-top">
        <h2>Test Feedback</h2>
        <button type="button" class="exit-test-btn" onclick="exitTest()">Exit Test</button>
      </div>

      <div class="feedback-green-line"></div>

      <div class="feedback-box">
        <div class="feedback-title">Test Result</div>
        <div class="feedback-score-summary">
          ${getFeedbackScoreSummaryHtml()}
        </div>
        <div class="feedback-note">
          Showing all ${totalFeedbackRows} question items. Double questions are shown separately as (a) and (b).
        </div>

        <div class="feedback-table-wrap">
          <table class="feedback-table">
            <thead>
              <tr>
                <th>No.</th>
                <th>セクション<br><span>Section</span></th>
                <th>カテゴリー<br><span>Category</span></th>
                <th>正誤<br><span>Result</span></th>
                <th>あなたが選んだ答え<br><span>Selected Answer(s)</span></th>
                <th>正答<br><span>Correct Answer(s)</span></th>
              </tr>
            </thead>
            <tbody>
              ${getFeedbackRows()}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  document.documentElement.style.overflowY = "auto";
  document.body.style.overflowY = "auto";
  window.scrollTo(0, 0);
}

function exitTest(){
  if (!submitted || !secureSubmitResult) return;

  stopExamProtection();

  if (window.Android && typeof window.Android.unlockExam === "function") {
    window.Android.unlockExam();
  }

  if (window.history.length > 1) {
    window.history.back();
  } else {
    window.location.replace("login.html");
  }
}

async function startSecureTestApplication(){
  if(testAppStarted) return;
  testAppStarted = true;

  try{
    // Dynamic import means the existing test HTML does not need a Firebase SDK
    // script tag. Keep firebase-security.js and firebase-config.js beside script.js.
    const securityModule = await import("./firebase-security.js");
    await securityModule.securityReady;

    const user = await window.jftSecurity.requireApprovedUser();
    if(!user) return;

    const attempt = await window.jftSecurity.startAttempt(MOCK_TEST_ID);
    secureAttemptId = attempt.attemptId;

    // Activate capture/leak protection only after the approved attempt really starts.
    startExamProtection(user);
    document.getElementById("appShell").hidden = false;
    deadline = Date.now() + 60 * 60 * 1000;

    loadQuestion();
    updateTimer();
    timerIntervalId = setInterval(updateTimer, 1000);

    // Lock Android Back only after the approved secure attempt starts.
    if (window.Android && typeof window.Android.lockExam === "function") {
      window.Android.lockExam();
    }
  }catch(error){
    console.error("Secure test startup failed:", error);
    const code = String(error?.code || "");
    const isAccessState = code.startsWith("access/") || code.includes("permission-denied");
    const title = isAccessState ? "Mock Test Access Required" : "Test Security Setup Error";
    const intro = isAccessState
      ? "यो account लाई Miraisen Admin approval भएपछि मात्र Mock Test सुरु गर्न मिल्छ।"
      : "Firebase Authentication / Firestore सुरु हुन सकेन।";
    document.body.innerHTML = `
      <div style="max-width:760px;margin:60px auto;padding:30px;font-family:Arial,sans-serif;border:1px solid #ddd;border-radius:12px;background:#fff;">
        <h2 style="margin-top:0;color:${isAccessState ? "#8a5a00" : "#b00020"};">${title}</h2>
        <p>${intro}</p>
        <p style="white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:6px;">${String(error.message || error)}</p>
        ${isAccessState ? "" : "<p><b>firebase-config.js</b> मा आफ्नो Firebase configuration राखिएको छ कि छैन जाँच गर्नुहोस्।</p>"}
        <p><a href="login.html">Login / Approval Status page मा जानुहोस्</a></p>
      </div>`;
  }
}

if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", startSecureTestApplication);
}else{
  startSecureTestApplication();
}
