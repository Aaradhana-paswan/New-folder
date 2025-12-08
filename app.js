/* ---------------------------------------------------------
   ChatBot AI – HIGH LEVEL BOT WITH GOOGLE SEARCH
   PRIVATE AI CHAT (Option 1) – UPGRADED APP.JS
----------------------------------------------------------*/

import {
  auth,
  signOutUser,
  pushPrivateMessage,
  listenPrivateMessages,
  setTyping,
  listenTyping,
  uploadFile
} from "./firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";

/* ---------- GOOGLE CUSTOM SEARCH CONFIG ------------------ */
/* These must match your Google Console settings */
const GOOGLE_API_KEY = "AIzaSyCcc7SWmOCwl7K7ctYaSwpJMU7B_BNMDRY";
const GOOGLE_CX      = "00959f515b26848b6";

/* ---------- UI refs -------------------------------------- */
const messagesEl   = document.getElementById("messages");
const msgInput     = document.getElementById("msg-input");
const sendBtn      = document.getElementById("send-btn");
const emojiBtn     = document.getElementById("emoji-btn");
const emojiPicker  = document.getElementById("emoji-picker");
const micBtn       = document.getElementById("mic-btn");
const attachBtn    = document.getElementById("attach-btn");
const fileInput    = document.getElementById("fileInput");
const typingEl     = document.getElementById("typing");
const welcomeEl    = document.getElementById("welcome");
const ttsToggle    = document.getElementById("ttsToggle");

const jokeBtn      = document.getElementById("btn-joke");
const factBtn      = document.getElementById("btn-fact");
const weatherCity  = document.getElementById("weatherCity");
const weatherBtn   = document.getElementById("btn-weather");

const btnSignout   = document.getElementById("btn-signout");
const userNameEl   = document.getElementById("current-user-name");
const userEmailEl  = document.getElementById("current-user-email");
const userAvatarEl = document.getElementById("user-avatar");

let currentUser    = null;
let rendered       = new Set();
let typingTimeout  = null;
let botBusy        = false;
let userMemory     = {};   // simple local memory per user (name etc.)

/* ---------------------------------------------------
   SMALL HELPERS
----------------------------------------------------*/
function memoryKey(uid) {
  return `chatbot_memory_${uid}`;
}

function loadMemory(uid) {
  try {
    const raw = localStorage.getItem(memoryKey(uid));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveMemory() {
  if (!currentUser) return;
  try {
    localStorage.setItem(memoryKey(currentUser.uid), JSON.stringify(userMemory));
  } catch {
    // ignore
  }
}

function capitalizeWords(str) {
  return str.replace(/\b[a-z]/g, ch => ch.toUpperCase());
}

/* ---------------------------------------------------
   EMOJI PICKER
----------------------------------------------------*/
const EMOJIS = [
  "😀","😁","😂","🤣","😊","🙂","😉","😍","🤔","😴",
  "😢","😡","👍","👎","🎉","🔥","🌟","❤️","🤖","🎧"
];

function buildEmojiPicker() {
  emojiPicker.innerHTML = "";
  EMOJIS.forEach(e => {
    const b = document.createElement("button");
    b.textContent = e;
    b.onclick = () => {
      msgInput.value += e;
      msgInput.focus();
      emojiPicker.style.display = "none";
    };
    emojiPicker.appendChild(b);
  });
}
buildEmojiPicker();

emojiBtn.onclick = (e) => {
  e.stopPropagation();
  emojiPicker.style.display =
    emojiPicker.style.display === "block" ? "none" : "block";
};

document.addEventListener("click", (e) => {
  if (e.target !== emojiBtn && !emojiPicker.contains(e.target)) {
    emojiPicker.style.display = "none";
  }
});

/* ---------------------------------------------------
   FILE ATTACH
----------------------------------------------------*/
attachBtn.onclick = () => fileInput.click();
fileInput.onchange = () => {
  if (fileInput.files.length) {
    msgInput.placeholder = `Selected: ${fileInput.files[0].name}`;
  } else {
    msgInput.placeholder = "Type a message...";
  }
};

/* ---------------------------------------------------
   TYPING INDICATOR
----------------------------------------------------*/
msgInput.oninput = () => {
  if (!currentUser) return;

  setTyping(currentUser.uid, {
    name: currentUser.displayName || userMemory.name || "You",
    ts: Date.now()
  });

  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => setTyping(currentUser.uid, null), 2000);
};

/* ---------------------------------------------------
   VOICE RECORDING
----------------------------------------------------*/
let recorder = null, audioChunks = [];

micBtn.onclick = async () => {
  if (!currentUser) return alert("Sign in first");

  if (!recorder) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorder = new MediaRecorder(stream);
      audioChunks = [];

      recorder.ondataavailable = e => audioChunks.push(e.data);

      recorder.onstop = async () => {
        const blob = new Blob(audioChunks, { type: "audio/webm" });
        const file = new File(
          [blob],
          `voice_${Date.now()}.webm`,
          { type: "audio/webm" }
        );
        const url = await uploadFile(
          `privateUploads/${currentUser.uid}/${file.name}`,
          file
        );

        await sendMessage("[Voice Message]", {
          file: { name: file.name, url }
        });

        recorder = null;
        micBtn.textContent = "🎤";
      };

      recorder.start();
      micBtn.textContent = "⏺";
    } catch {
      alert("Microphone permission required.");
    }
  } else {
    recorder.stop();
  }
};

/* ---------------------------------------------------
   SAFETY FILTERS (ABUSE / SPAM)
----------------------------------------------------*/
function detectFlags(text) {
  const t = text.toLowerCase();
  const abuseWords = [
    "fuck","shit","bitch","asshole","bastard","slut","dick","sex"
  ];
  return {
    abuse: abuseWords.some(w => t.includes(w)),
    spam: /https?:\/\/|www\.|CLICK HERE|BUY NOW/i.test(text)
  };
}

function detectTone(text) {
  const pos = ["good","great","awesome","nice","amazing","happy"];
  const neg = ["bad","sad","angry","terrible","hate"];
  let score = 0;
  const t = text.toLowerCase();
  pos.forEach(p => { if (t.includes(p)) score++; });
  neg.forEach(n => { if (t.includes(n)) score--; });
  return score > 0 ? "positive" : score < 0 ? "negative" : "neutral";
}

/* ---------------------------------------------------
   GBV INTENT DETECTION + SAFETY REPLIES
----------------------------------------------------*/
function detectGBVIntent(t) {
  // t already lowercased
  const dangerPhrases = [
    "i'm in danger","im in danger","i am in danger",
    "he will kill me","they will kill me",
    "i feel unsafe","i am not safe","i'm not safe",
    "please help me quickly","help me fast","help me now",
    "emergency","urgent help"
  ];

  const stalkingPhrases = [
    "stalking me","someone is stalking me","stalker",
    "following me","someone is following me",
    "mera peecha kar raha","mera picha kar raha"
  ];

  const harassmentPhrases = [
    "harassment","harassing","harassed",
    "eve teasing","teasing me","touching me inappropriately",
    "molesting","catcalling","college me harassment",
    "office me harassment","workplace harassment"
  ];

  const blackmailPhrases = [
    "blackmail","nude","nudes","photos leak","photo leak",
    "leak my photos","leak my pics","bf blackmailing",
    "boyfriend blackmailing","intimate photos",
    "threatening to post","revenge porn"
  ];

  const generalGBVWords = [
    "sexual assault","sexual abuse","domestic violence",
    "violence at home","marital rape","forced marriage",
    "acid attack","dowry harassment"
  ];

  const legalPhrases = [
    "legal help","legal support","law for women","mahila kanoon",
    "women's rights","womens rights","rights for women",
    "gbv law","harassment law","stalking law","cyber crime complaint"
  ];

  const isDanger      = dangerPhrases.some(p => t.includes(p));
  const isStalking    = stalkingPhrases.some(p => t.includes(p));
  const isHarassment  = harassmentPhrases.some(p => t.includes(p));
  const isBlackmail   = blackmailPhrases.some(p => t.includes(p));
  const isGeneralGBV  = generalGBVWords.some(p => t.includes(p));
  const wantsLegal    = legalPhrases.some(p => t.includes(p));

  if (isDanger)     return { type: "danger" };
  if (isBlackmail)  return { type: "blackmail" };
  if (isStalking)   return { type: "stalking" };
  if (isHarassment) return { type: "harassment" };
  if (wantsLegal)   return { type: "legal" };
  if (isGeneralGBV || t.includes("abuse") || t.includes("violence")) {
    return { type: "general" };
  }

  // explicit menu: "safety help", "gbv help"
  if (t.includes("safety help") || t.includes("gbv help") || t.includes("women help")) {
    return { type: "menu" };
  }

  return null;
}

function gbvCommonIntro() {
  return (
    "🤍 You are not alone.\n\n" +
    "Main sirf ek chatbot hoon, lekin bina judge kiye tumhari baat sun sakta hoon " +
    "aur safe steps suggest kar sakta hoon.\n\n" +
    "Yeh chat anonymous hai — mujhe tumhara naam, location, ya phone number nahi pata. " +
    "Agar tum comfortable ho, thoda detail me bata sakti ho ki kya ho raha hai.\n\n"
  );
}

function gbvEmergencyReply() {
  return (
    "🚨 **Emergency Safety Steps (India & Nepal)**\n\n" +
    gbvCommonIntro() +
    "1️⃣ **Sabse pehle apni jaan ki safety**\n" +
    "- Agar possible ho, turant kisi **safe jagah** chale jao (friend ke ghar, neighbour, crowded area).\n" +
    "- Kisi **trusted adult** ko batao: parents, guardian, teacher, ya close relative.\n\n" +
    "2️⃣ **Emergency number par call karo** (agar safe hai):\n" +
    "- **India:** 112 (all-in-one), Police: 100, Women Helpline: 181\n" +
    "- **Nepal:** Police: 100, Women Commission Helpline: 1145\n\n" +
    "3️⃣ **Jitna ho sake clear bolo**\n" +
    "- Kya ho raha hai\n" +
    "- Kahan ho (city/area/nearby landmark)\n" +
    "- Kisne dhamki di ya attack kiya\n\n" +
    "4️⃣ **Mobile safety tips**\n" +
    "- Phone ka battery charge rakho.\n" +
    "- Location **sirf trusted person** ke saath share karo (close friend/family), kisi stranger se nahi.\n\n" +
    "5️⃣ **Tumhari galti nahi hai**\n" +
    "Jo bhi ho raha hai, **tum responsible nahi ho**. Best step hai apni safety ke liye help lena – " +
    "police, women helpline, ya trusted adult se.\n\n"
  );
}

function gbvHarassmentReply() {
  return (
    "💬 **Harassment Support (College / Office / Public Place)**\n\n" +
    gbvCommonIntro() +
    "🔹 **1️⃣ Record Everything (Evidence)**\n" +
    "- Date, time, place note karo\n" +
    "- Chats, calls, social media messages ke screenshots lo\n" +
    "- Emails, voice notes (agar safe ho) save karo\n" +
    "- Witnesses (friends / classmates) ke naam likho\n\n" +
    "🔹 **2️⃣ Tell a Trusted Person**\n" +
    "- Friend\n" +
    "- Teacher / mentor\n" +
    "- Counsellor\n" +
    "- Family member\n\n" +
    "🔹 **3️⃣ If in College / University**\n" +
    "- **Internal Complaints Committee (ICC)** ko report karo\n" +
    "- Trusted teacher / HOD ko inform karo\n" +
    "- Colleges legally complaint process follow karte hain\n\n" +
    "🔹 **4️⃣ If in Workplace**\n" +
    "- HR ko inform karo\n" +
    "- Internal Complaints Committee / Women Cell ko report karo\n\n" +
    "🔹 **5️⃣ Police Options (India)**\n" +
    "- IPC **354** – Physical harassment\n" +
    "- IPC **354A** – Sexual harassment\n" +
    "- IPC **509** – Verbal harassment\n" +
    "- Nearest police station me **FIR** likhwa sakti ho\n" +
    "- Women Helpline: **181**\n\n" +
    "🔹 **6️⃣ Police Options (Nepal)**\n" +
    "- Police hotline: **100**\n" +
    "- Women Commission Helpline: **1145**\n\n" +
    "Agar chaho to likh sakti ho: **“Harassment exactly kya hua?”**\n" +
    "Main step-by-step safe planning me help karunga.\n"
  );
}

function gbvStalkingReply() {
  return (
    "👀 **Stalking / Someone following you**\n\n" +
    gbvCommonIntro() +
    "🔹 **Jo tum kar sakti ho (safe way me):**\n" +
    "1️⃣ **Pattern note karo**\n" +
    "- Kab, kahan, kitni baar koi follow ya wait karta hai.\n" +
    "- Agar online stalking hai, to chats, DMs, fake accounts ke screenshots save karo.\n\n" +
    "2️⃣ **Direct confrontation se bachne ki koshish karo**\n" +
    "- Agar unsafe lagta hai, us se argue ya fight mat karo.\n" +
    "- Friends ke saath travel karo, dark/isolated places avoid karo.\n\n" +
    "3️⃣ **Legal steps (India)**\n" +
    "- Stalking ek crime hai (IPC **354D**).\n" +
    "- Women helpline **181** ya nearest police station se guide mil sakti hai.\n\n" +
    "4️⃣ **Legal steps (Nepal)**\n" +
    "- Cyber harassment / stalking ke case me Police (100) ya NWC helpline **1145** se contact karo.\n\n" +
    "Chahe tum India me ho ya Nepal me, tumhara right hai **safe feel karna**.\n"
  );
}

function gbvBlackmailReply() {
  return (
    "🔐 **BF blackmailing / photos leak ki dhamki**\n\n" +
    gbvCommonIntro() +
    "⚠️ **Important:**\n" +
    "- **Jo bhi intimate photo / video tumhare against use ki ja rahi hai, woh tumhari galti nahi hai.**\n" +
    "- Blackmail, nude photos se threaten karna, leak ki dhamki dena **crime** hai (India aur Nepal, dono jagah).\n\n" +
    "1️⃣ **Screenshots & proof save karo**\n" +
    "- Chats, DMs, call logs, threats, social media IDs sabka screenshot lo.\n" +
    "- Unhe safe folder me rakho (aur kisi stranger se share mat karo).\n\n" +
    "2️⃣ **Jo tum avoid kar sakti ho**\n" +
    "- Blackmailer ki demand fulfil karne se situation aur worse ho sakti hai.\n" +
    "- Zyada personal info / new photos mat bhejo.\n\n" +
    "3️⃣ **Legal options (India)**\n" +
    "- National Cyber Crime Portal (online complaint).\n" +
    "- Local police station ya women cell se contact.\n\n" +
    "4️⃣ **Legal options (Nepal)**\n" +
    "- Police ke Cyber Crime unit ya helpline **1145** par report.\n\n" +
    "5️⃣ **Trusted support**\n" +
    "- Kisi **trusted adult** ko jarur involve karo: sister, cousin, parent, teacher.\n"
  );
}

function gbvLegalInfoReply() {
  return (
    "📚 **Basic Legal Awareness (GBV – Nepal first, then India)**\n\n" +
    "🇳🇵 **Nepal – protections (general idea):**\n" +
    "- Domestic violence, sexual harassment, rape, cyber abuse sab criminal offences hain.\n" +
    "- National Women Commission, local police aur courts ke through complaints ho sakti hain.\n\n" +
    "🇮🇳 **India – protections (examples):**\n" +
    "- **Domestic Violence Act, 2005** – physical, emotional, economic abuse against women at home.\n" +
    "- **IPC 354 / 354A / 354D / 509** – sexual harassment, stalking, obscene comments, unwanted touch.\n" +
    "- **POCSO Act** – minors (18 se kam) ke against sexual offences.\n" +
    "- Workplace harassment ke liye **POSH Act**.\n\n" +
    "📝 **Report process (basic idea):**\n" +
    "1️⃣ Nearest police station / women cell me jaakar complaint likhwa sakti ho.\n" +
    "2️⃣ Apne paas jitna bhi **evidence** hai (screenshots, messages, voice notes, photos) lekar jao.\n" +
    "3️⃣ Agar directly police ke paas jaane se dar lagta hai, pehle **women helpline** par phone karke procedure puch sakti ho.\n\n" +
    "⚠️ Main exact legal advice nahi de sakta, lekin main tumhe basic rights aur next safe step samjhane me help kar sakta hoon.\n"
  );
}

function gbvMenuReply() {
  return (
    "🛡️ **Safety & GBV Support – You can type:**\n\n" +
    "- “Someone is stalking me”\n" +
    "- “BF blackmailing”\n" +
    "- “Harassment in college” / “harassment at work”\n" +
    "- “I’m in danger”\n" +
    "- “Legal help for harassment”\n\n" +
    "Main tumhe **step-by-step guidance**, emergency numbers,\n" +
    "basic legal info, aur emotional support me help karunga – anonymously, 24/7.\n"
  );
}

function gbvHelplineDirectoryReply() {
  return (
    "📞 **Important Helplines (India & Nepal)**\n\n" +
    "**India:** 112 (all-in-one), Police: 100, Women Helpline: 181\n" +
    "**Nepal:** Police: 100, Women Helpline (NWC): 1145\n\n" +
    "**India:** Cyber Helpline (online abuse / blackmail): 1930\n" +
    "**Nepal:** National Cyber Crime Bureau: 977-1-4211919\n\n" +
    "**India:** Child Helpline (18 se kam victims): 1098\n" +
    "**Nepal:** Child Helpline (Child Workers Rescue): 1098\n\n" +
    "**India:** Women Safety Helpline (state-wise local numbers available)\n" +
    "**Nepal:** “Hello Sarkar” (government grievance): 1111\n\n" +
    "**India:** Nearest Police Station me free FIR registration\n" +
    "**Nepal:** Local Police Office me complaint + statement recording support\n"
  );
}

/* special: slap legal info – Nepal first, then India */
function gbvSlapLegalReply() {
  return (
    "⚖️ **Someone slapped you without reason – basic legal options**\n\n" +
    "Yeh general information hai, proper legal advice ke liye hamesha lawyer ya legal aid centre se baat karna zaroori hai.\n\n" +
    "🇳🇵 **Nepal (general idea):**\n" +
    "- Bina wajah thappad marna ya physical attack karna assault / violence ke category me aa sakta hai.\n" +
    "- Tum nearest **Police Office** me complaint de sakti ho, jahan tum date, time, jagah, reason aur witness ke naam bata sakti ho.\n" +
    "- Agar baar-baar violence ho raha hai, ya serious injury hai, toh police case ko aur strong treat kar sakti hai.\n\n" +
    "🇮🇳 **India (general idea):**\n" +
    "- Bina reason thappad marna generally **assault / hurt** ke offence me aata hai (IPC ke different sections use hote hain, exact situation ke hisaab se).\n" +
    "- Tum nearest **police station** me complaint ya FIR likhwa sakti ho.\n" +
    "- Agar incident public place me hua ho ya repeat ho raha ho, tum **women cell** ya **181 women helpline** se bhi guidance le sakti ho.\n\n" +
    "📝 **Useful steps:**\n" +
    "- Incident ki details likh lo (date, time, jagah, kya hua, kisne thappad maara).\n" +
    "- Agar koi witness ho to unka naam note karo.\n" +
    "- Possible ho to kisi trusted family member / friend ke saath police ya legal aid office jao.\n\n" +
    "Tumhara right hai ki tum iss violence ke against complaint kar sako aur safe feel kar sako.\n"
  );
}

/* ---------------------------------------------------
   MATH SOLVER
----------------------------------------------------*/
function looksLikeMath(text) {
  const t = text.replace(/\s+/g, "");
  if (!/[0-9]/.test(t)) return false;
  return /^[0-9+\-*/().%^]+$/.test(t);
}

function evalMathExpression(expr) {
  const sanitized = expr.replace(/[^0-9+\-*/().%^]/g, "");
  if (!sanitized) throw new Error("Empty expression");
  const jsExpr = sanitized.replace(/\^/g, "**");
  // VERY simple & restricted eval
  // eslint-disable-next-line no-new-func
  const fn = new Function(`return (${jsExpr});`);
  const result = fn();
  if (typeof result !== "number" || !isFinite(result)) {
    throw new Error("Invalid result");
  }
  return result;
}

/* ---------------------------------------------------
   BOT RESPONSES (LOCAL + GOOGLE)
----------------------------------------------------*/
const JOKES = [
  "Why did the computer crash? Because it had too many windows open.",
  "Why do programmers love dark mode? Because light attracts bugs."
];

const FACTS = [
  "Octopuses have three hearts.",
  "Strawberries are not berries—but bananas are!"
];

/* ---- GOOGLE WEB SEARCH ANSWER (ChatGPT-like) ----- */
/* simple=true → short, no extra bullet points */
async function answerFromWeb(query, options = {}) {
  const { simple = false } = options;

  if (!GOOGLE_API_KEY || !GOOGLE_CX) {
    return "Web search is not configured. Ask your developer to add Google API key and CX.";
  }

  const url =
    "https://www.googleapis.com/customsearch/v1" +
    `?key=${encodeURIComponent(GOOGLE_API_KEY)}` +
    `&cx=${encodeURIComponent(GOOGLE_CX)}` +
    `&q=${encodeURIComponent(query)}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error("Google search error:", await res.text());
      return "I tried to search on Google but something went wrong.";
    }

    const data  = await res.json();
    const items = data.items || [];
    if (!items.length) {
      return "I couldn’t find a clear answer for that. Try asking it in a different way.";
    }

    const main = items[0];
    let base = (main.snippet || "").replace(/\s+/g, " ").trim();
    if (!base) base = "I found some information online, but the summary text is missing.";

    if (simple) {
      // short, clean answer (for “what is computer” etc.)
      return base;
    }

    // normal mode – add extra snippets + note
    const others = items.slice(1, 3);
    let answer = base;

    if (others.length) {
      const extraSnippets = others
        .map(it => (it.snippet || "").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      if (extraSnippets.length) {
        answer += "\n\nHere are a couple more helpful points:\n";
        extraSnippets.forEach(s => {
          answer += `• ${s}\n`;
        });
      }
    }

    answer += "\n\n(Answer summarized from web search results.)";
    return answer;
  } catch (e) {
    console.error(e);
    return "Web search failed. Please check your internet connection or try again later.";
  }
}

/* -------- WEATHER API (Open-Meteo) ----------------- */
async function getWeather(city) {
  try {
    const geo = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        city
      )}&count=1`
    );
    const gj = await geo.json();
    if (!gj.results?.length) return `City not found: ${city}`;

    const loc = gj.results[0];
    const w   = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current_weather=true`
    );
    const j = await w.json();
    const c = j.current_weather;

    return `Weather in ${loc.name}: ${c.temperature}°C, wind ${c.windspeed} km/h.`;
  } catch {
    return "Weather service error.";
  }
}

/* TTS */
function speak(text) {
  if (!("speechSynthesis" in window)) return;

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang  = "en-US";
  utter.rate  = 1;
  utter.pitch = 1;

  const voices = speechSynthesis.getVoices();
  const enVoice = voices.find(v => v.lang.startsWith("en"));
  if (enVoice) utter.voice = enVoice;

  speechSynthesis.speak(utter);
}

/* ---- MAIN BOT LOGIC -------------------------------- */
async function generateBotReply(text) {
  const raw = text.trim();
  if (!raw) return "Please type something so I can reply 🙂";

  const t = raw.toLowerCase();

  /* ---------- MEMORY: NAME ------------------------- */
  const nameMatch = t.match(/\bmy name is ([a-z ]+)/i) ||
                    t.match(/\bcall me ([a-z ]+)/i);
  if (nameMatch) {
    const foundName = capitalizeWords(nameMatch[1].trim());
    userMemory.name = foundName;
    saveMemory();
    return `Nice to meet you, ${foundName}! I’ll remember your name for this device.`;
  }

  /* ---------- GREETINGS ---------------------------- */
  if (t === "hi" || t === "hello" || t.startsWith("hi ") || t.startsWith("hello ")) {
    const nm = userMemory.name || (currentUser?.displayName || "there");
    return `Hi ${nm}! 👋 What would you like to talk about today?`;
  }
  if (t.includes("good morning")) {
    return "Good morning! 🌞 Hope your day goes really well.";
  }
  if (t.includes("good night")) {
    return "Good night! 😴 Sleep well and see you later.";
  }
  if (t.includes("how are you")) {
    return "I’m just code, but I’m feeling helpful today! How are you doing?";
  }

  /* ---------- SPECIAL GBV / SAFETY Q&A (Hindi/Nepali) --- */
  // 1) Me depression me hu, koi baat karne wala nahi. Help.
  if (t.includes("depression me hu") || t.includes("depression mein hu")) {
    return (
      "I’m here with you.\n" +
      "🫶 You are valued and important.\n" +
      "💬 Slow breathing lo.\n" +
      "📞 Nepal Suicide Prevention helpline: 1166\n" +
      "😞 Mann halka karna chaho to mujhse baat karo.\n" +
      "You are stronger than you think."
    );
  }

  // 2) Mera ex mujhe blackmail kar raha hai. Me dar gayi hoon.
  if (t.includes("mera ex mujhe blackmail kar raha") || t.includes("ex mujhe blackmail")) {
    return (
      "You’re not alone.\n" +
      "Blackmail is a punishable offence.\n" +
      "📸 Proof collect karo (messages, screenshots)\n" +
      "📞 Police hotline: 100\n" +
      "📢 Cyber Bureau ma complaint\n" +
      "🔒 Kisi bhi demand ko accept na karo\n" +
      "I’m here to support you."
    );
  }

  // 3) Taxi driver wrong route le gaya hai. Help!
  if (t.includes("taxi driver wrong route") || t.includes("taxi driver galat rasta")) {
    return (
      "Stay alert.\n" +
      "📍 Immediately share live location with someone.\n" +
      "🗣️ Driver se bolo: ‘Ye wrong route hai, please stop.’\n" +
      "🚪 Nearby safe jagah me utar jao.\n" +
      "📞 Emergency feel ho to 100 call karo.\n" +
      "Your safety is priority."
    );
  }

  // 4) Mujhe kisi ne forcefully photo/videyo liya. Kya karu?
  if (t.includes("forcefully photo") || t.includes("forcefully video") || t.includes("forcefully videyo")) {
    return (
      "This is a crime.\n" +
      "📸 Evidence collect karo: date/time/place\n" +
      "📢 Cyber Bureau ma report garna sakinchha\n" +
      "📞 Call 100 immediately if threat hai\n" +
      "Don’t panic. Your privacy is legally protected."
    );
  }

  // 5) Mujhe ghar me mar-pit hoti hai. Kaha complain karu?
  if (t.includes("ghar me mar-pit hoti hai") || t.includes("ghar me marpit hoti hai")) {
    return (
      "I’m really sorry you’re facing this.\n" +
      "🏛️ Nepal’s Domestic Violence Act protects you.\n" +
      "📞 Call 1091 (Women helpline)\n" +
      "📞 Or 100 police\n" +
      "🏠 Safe shelters available in every district.\n" +
      "You are not at fault. I’m here for you."
    );
  }

  // 6) Meri hostel warden meri complain sun nahi rahi. Kya karu?
  if (t.includes("hostel warden meri complain sun nahi rahi") || t.includes("hostel warden complain")) {
    return (
      "Try these steps:\n" +
      "1️⃣ Written complain do — written proof strong hota hai.\n" +
      "2️⃣ Another senior staff ko inform karo.\n" +
      "3️⃣ Emergency ho to parents ko call karo.\n" +
      "4️⃣ Har harassment legally report ho sakta hai.\n" +
      "I can help draft your complaint if you want."
    );
  }

  // 7) Night bus ma seat mate bar-bar touch kar raha hai. Help!
  if (t.includes("night bus ma seat mate") || t.includes("seat mate bar-bar touch")) {
    return (
      "Move away instantly.\n" +
      "🗣️ Loudly bolo: ‘Please don’t touch me.’\n" +
      "📍 Conductor ya nearby women ko inform karo.\n" +
      "📞 Emergency ma 100 call garna sakinchha.\n" +
      "Your safety comes first."
    );
  }

  // 8) Online ek ladka mujhe fake id se disturb kar raha hai. Me kya karu?
  if (t.includes("fake id se disturb") || t.includes("fake id se message")) {
    return (
      "Immediately:\n" +
      "🔒 Block the account\n" +
      "📸 Screenshots lo\n" +
      "📢 Cyber Crime Nepal ma report garna sakinchha\n" +
      "📞 Toll free helpline: 1660-01-66666\n" +
      "Do not reply. You are not alone."
    );
  }

  // 9) Mera boyfriend gussa me mujhe dhamki deta hai. Kya ye violence hai?
  if (t.includes("boyfriend gussa me mujhe dhamki deta hai") || t.includes("bf dhamki deta hai")) {
    return (
      "Yes. Verbal threats and mental pressure both count as gender-based violence.\n" +
      "🧠 Aapki safety most important hai.\n" +
      "💬 Kisi trusted friend/family ko situation batao.\n" +
      "⚖️ Nepal ma Domestic Violence Act le yesko protection dincha.\n" +
      "You deserve respect and safety."
    );
  }

  // 10) Mujhe koi road par follow kar raha hai, me kya karu?
  if (t.includes("road par follow kar raha") || t.includes("koi mujhe follow kar raha")) {
    return (
      "Please stay calm.\n" +
      "📍 Sabse pehle kisi crowded jagah me chali jao—shop, medical store, tea stall.\n" +
      "📞 Agar danger feel ho raha hai, 100/1091 call karo.\n" +
      "📱 Apna live location kisi trusted person ko bhejo.\n" +
      "👀 Us person ko face-to-face confront na karo.\n" +
      "I’m with you. Stay safe."
    );
  }

  /* ---------- GBV / SAFETY HELPDESK ---------------- */
  const gbvIntent = detectGBVIntent(t);
  if (gbvIntent) {
    switch (gbvIntent.type) {
      case "danger":     return gbvEmergencyReply();
      case "harassment": return gbvHarassmentReply();
      case "stalking":   return gbvStalkingReply();
      case "blackmail":  return gbvBlackmailReply();
      case "legal":      return gbvLegalInfoReply();
      case "general":    return gbvLegalInfoReply();
      case "menu":       return gbvMenuReply();
      default:           break;
    }
  }

  // direct helpline keywords
  if (t.includes("helpline") || t.includes("emergency number") || t.includes("emergency numbers")) {
    return gbvHelplineDirectoryReply();
  }

  // slap legal question (Nepal first, then India)
  if (t.includes("slapped me") || t.includes("slap me") || t.includes("someone slapped me")) {
    return gbvSlapLegalReply();
  }

  /* ---------- MATH SOLVER -------------------------- */
  const solveMatch = t.match(/^solve (.+)$/);
  let mathExpr = null;
  if (solveMatch) {
    mathExpr = solveMatch[1];
  } else if (looksLikeMath(raw)) {
    mathExpr = raw;
  }
  if (mathExpr) {
    try {
      const result = evalMathExpression(mathExpr);
      return `${mathExpr.trim()} = ${result}`;
    } catch {
      return "That looks like a math expression, but I couldn’t safely evaluate it.";
    }
  }

  /* ---------- AI WRITING / EXPLANATION MODE -------- */
  if (/^explain /.test(t) || /^write /.test(t) || t.includes("essay on") || t.includes("paragraph on")) {
    let topic = raw
      .replace(/^explain\s+/i, "")
      .replace(/^write\s+(an\s+)?(essay|paragraph)\s+(on|about)\s+/i, "")
      .trim();
    if (!topic) topic = "the topic you asked";

    const webAnswer = await answerFromWeb(topic, { simple: false });

    return `Here’s a simple explanation of **${topic}**:\n\n${webAnswer}`;
  }

  /* ---------- SIMPLE LOCAL FUN TOOLS --------------- */
  if (t.includes("joke")) {
    return JOKES[Math.floor(Math.random() * JOKES.length)];
  }
  if (t.includes("fact")) {
    return FACTS[Math.floor(Math.random() * FACTS.length)];
  }

  /* ---------- WEATHER ------------------------------ */
  const wMatch = t.match(/weather in ([a-z ,]+)/i);
  if (wMatch) {
    return await getWeather(wMatch[1]);
  }

  /* ---------- DEFINITION-STYLE ("what is ...") ----- */
  const whatIsMatch = t.match(/^(what is|define|explain) (.+)\??$/i);
  if (whatIsMatch) {
    const topic = whatIsMatch[2];
    const webAnswer = await answerFromWeb(topic, { simple: true });
    return `Here’s a clear explanation of **${topic}**:\n\n${webAnswer}`;
  }

  /* ---------- GENERAL QUESTION → GOOGLE ------------ */
  return await answerFromWeb(raw, { simple: false });
}

/* ---------------------------------------------------
   SEND MESSAGE
----------------------------------------------------*/
async function sendMessage(text, extra = {}) {
  if (!currentUser) return;

  const flags = detectFlags(text);
  const tone  = detectTone(text);

  await pushPrivateMessage(currentUser.uid, {
    text,
    fromId:   currentUser.uid,
    fromName: currentUser.displayName || userMemory.name || "You",
    ts:       Date.now(),
    isBot:    false,
    flags,
    meta: { tone },
    ...extra
  });

  if (flags.abuse) {
    await pushPrivateMessage(currentUser.uid, {
      text:     "Your message was flagged as abusive.",
      fromId:   "system",
      fromName: "System",
      isBot:    true,
      ts:       Date.now()
    });
    return;
  }

  if (botBusy) return;
  botBusy = true;

  setTimeout(async () => {
    const reply = await generateBotReply(text);
    await pushPrivateMessage(currentUser.uid, {
      text:     reply,
      fromId:   "bot",
      fromName: "AI Assistant",
      isBot:    true,
      ts:       Date.now(),
      meta: { tone: detectTone(reply) }
    });

    if (ttsToggle.checked) speak(reply);
    botBusy = false;
  }, 400 + Math.random() * 500);
}

/* ---------------------------------------------------
   SEND BUTTON
----------------------------------------------------*/
sendBtn.onclick = async () => {
  const t = msgInput.value.trim();
  if (!t && !fileInput.files.length) return;

  let extra = {};
  if (fileInput.files.length) {
    const f   = fileInput.files[0];
    const url = await uploadFile(
      `privateUploads/${currentUser.uid}/${Date.now()}_${f.name}`,
      f
    );
    extra.file = { name: f.name, url };
    fileInput.value = "";
    msgInput.placeholder = "Type a message...";
  }

  await sendMessage(t || "[File Uploaded]", extra);
  msgInput.value = "";
};

msgInput.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sendBtn.click();
  }
};

/* ---------------------------------------------------
   LISTEN + RENDER + AUTO SCROLL
----------------------------------------------------*/
function startListening(uid) {
  messagesEl.innerHTML = "";
  rendered.clear();

  listenPrivateMessages(uid, (id, m) => {
    if (!rendered.has(id)) {
      renderMessage(id, m);
      rendered.add(id);
    }
  });

  listenTyping(uid, (v) => {
    typingEl.textContent = v ? `${v.name} is typing...` : "";
  });
}

function renderMessage(id, m) {
  const box = document.createElement("div");
  box.className = "msg";
  if (m.fromId === currentUser.uid) box.classList.add("me");
  if (m.isBot) box.classList.add("bot");
  if (m.flags?.abuse) box.classList.add("highlight-abuse");
  if (m.flags?.spam)  box.classList.add("highlight-spam");

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent =
    `${m.fromName} • ${new Date(m.ts).toLocaleTimeString()} • ${m.meta?.tone || ""}`;

  const body = document.createElement("div");

  if (m.file) {
    const a = document.createElement("a");
    a.href = m.file.url;
    a.textContent = m.file.name;
    a.target = "_blank";
    body.appendChild(a);
  }

  const p = document.createElement("div");
  p.innerHTML = m.text
    .replace(/\n/g, "<br>")
    .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>")  // bold markdown
    .replace(/###/g, "<br><br><b>")          // heading start
    .replace(/$/g, "</b>");                  // heading end
  body.appendChild(p);

  box.appendChild(meta);
  box.appendChild(body);
  messagesEl.appendChild(box);

  // AUTO-SCROLL
  setTimeout(() => {
    messagesEl.scrollTo({
      top: messagesEl.scrollHeight,
      behavior: "smooth"
    });
  }, 30);

  requestAnimationFrame(() => {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  });
}

/* ---------------------------------------------------
   QUICK ACTIONS
----------------------------------------------------*/
jokeBtn.onclick    = () => sendMessage("tell me a joke");
factBtn.onclick    = () => sendMessage("tell me a fact");
weatherBtn.onclick = () => {
  const city = weatherCity.value.trim();
  if (city) sendMessage(`weather in ${city}`);
};

/* ---------------------------------------------------
   SIGN OUT
----------------------------------------------------*/
btnSignout.onclick = async () => {
  await signOutUser();
  window.location.href = "index.html";
};

/* ---------------------------------------------------
   AUTH WATCH
----------------------------------------------------*/
onAuthStateChanged(auth, (user) => {
  currentUser = user;

  if (user) {
    // load memory for this user
    userMemory = loadMemory(user.uid);

    msgInput.disabled = false;
    sendBtn.disabled  = false;

    const displayName = user.displayName || userMemory.name || "User";

    userNameEl.textContent   = displayName;
    userEmailEl.textContent  = user.email || "";
    userAvatarEl.textContent = (displayName[0] || "U").toUpperCase();

    welcomeEl.textContent = `Hello ${displayName}, how can I assist you today? (You can also type "safety help" for women safety support.)`;

    startListening(user.uid);
  } else {
    window.location.href = "index.html";
  }
});

console.log("Chat app with upgraded Google + math + memory + GBV safety loaded ✔");