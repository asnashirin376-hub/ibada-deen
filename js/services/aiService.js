// Islamic AI Companion Service
// Offline-first built-in knowledge base (English & Malayalam) + fast Gemini fallback
import { Storage } from "./storage.js";
import { sanitizeMultilineText } from "../utils/sanitize.js";

// Admin default key: replace with your real Gemini API key for online fallback.
// Clients never need to enter an API key; common Islamic questions work 100% offline.
const DEFAULT_API_KEY = "YOUR_GEMINI_API_KEY_HERE";
const PLACEHOLDER_API_KEY = "YOUR_GEMINI_API_KEY_HERE";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODEL = "gemini-3.5-flash";
const REQUEST_TIMEOUT_MS = 8000;

const ISLAMIC_SYSTEM_INSTRUCTION =
  "Give brief, clear, authentic Islamic answers in 3-4 short sentences based on mainstream Quran and Sunnah. Reply in Malayalam if the user writes in Malayalam; otherwise reply in English.";

const DAILY_REMINDERS = [
  {
    en: "**Daily Spiritual Reminder**\n\"Verily, with every hardship comes ease.\" (Quran 94:6)\nNo difficulty lasts forever. Pause for a moment today, say **Alhamdulillah** three times, and trust that Allah is preparing better for you.",
    ml: "**ഇന്നത്തെ ആത്മീയ ഓർമ്മപ്പെടുത്തൽ**\n\"നിശ്ചയമായും ഓരോ പ്രയാസത്തിനൊപ്പവും എളുപ്പമുണ്ട്.\" (ഖുർആൻ 94:6)\nഒരു ബുദ്ധിമുട്ടും ശാശ്വതമല്ല. ഇന്ന് ഒരു നിമിഷം നിർത്തി മൂന്നു തവണ **അൽഹംദുലില്ലാഹ്** എന്ന് പറഞ്ഞ് അല്ലാഹുവിൽ ഭരമേൽപ്പിക്കുക."
  },
  {
    en: "**Daily Spiritual Reminder**\nThe Prophet (peace be upon him) said: \"The most beloved deeds to Allah are those done consistently, even if they are small.\" (Sahih al-Bukhari)\nProtect your five daily prayers and add one small good deed today.",
    ml: "**ഇന്നത്തെ ആത്മീയ ഓർമ്മപ്പെടുത്തൽ**\n\"ചെറുതാണെങ്കിലും സ്ഥിരമായി ചെയ്യുന്ന സൽക്കർമ്മങ്ങളാണ് അല്ലാഹുവിന് ഏറ്റവും പ്രിയപ്പെട്ടത്.\" (ബുഖാരി)\nഅഞ്ച് നേരത്തെ നിസ്കാരം സമയനിഷ്ഠയോടെ നിർവഹിച്ച് ഇന്ന് ഒരു ചെറിയ നല്ല കാര്യം കൂടി ചേർക്കുക."
  },
  {
    en: "**Daily Spiritual Reminder**\n\"So remember Me; I will remember you.\" (Quran 2:152)\nKeep your tongue moist with **SubhanAllah, Alhamdulillah, and Allahu Akbar** today—every remembrance brings calm to the heart.",
    ml: "**ഇന്നത്തെ ആത്മീയ ഓർമ്മപ്പെടുത്തൽ**\n\"അതിനാൽ നിങ്ങൾ എന്നെ ഓർക്കുക; ഞാൻ നിങ്ങളെയും ഓർക്കും.\" (ഖുർആൻ 2:152)\nഇന്ന് **സുബ്ഹാനല്ലാഹ്, അൽഹംദുലില്ലാഹ്, അല്ലാഹു അക്ബർ** എന്ന് ചൊല്ലി ഹൃദയത്തിന് സമാധാനം നേടുക."
  }
];

/**
 * Rich built-in offline Islamic Knowledge Base (English & Malayalam).
 * Matched locally in 0ms with zero internet required.
 */
const OFFLINE_KNOWLEDGE_BASE = [
  {
    id: "greeting",
    exactPhrases: ["hi", "hello", "hey", "salam", "salaam", "assalamu alaikum", "as-salamu alaykum", "assalam o alaikum", "അസ്സലാമു അലൈക്കും", "സലാം"],
    keywords: ["assalamu alaikum", "assalamualaykum", "salamu alaykum", "അസ്സലാമു അലൈക്കും"],
    weight: 4,
    en: "**Wa Alaykum Assalam wa Rahmatullahi wa Barakatuh!**\nHow can I help you today? You can ask me for authentic Duas, Dhikr benefits, prayer tips, or daily reminders—even offline.",
    ml: "**വ അലൈക്കും അസ്സലാം വ റഹ്മതുല്ലാഹി വ ബറകാതുഹ്!**\nഇന്ന് എനിക്ക് നിങ്ങളെ എങ്ങനെ സഹായിക്കാനാകും? പ്രാർത്ഥനകൾ (ദുആ), ദിക്റിന്റെ പുണ്യങ്ങൾ, നിസ്കാര വിവരങ്ങൾ, അല്ലെങ്കിൽ ഇന്നത്തെ ഓർമ്മപ്പെടുത്തൽ എന്നിവ ഇന്റർനെറ്റ് ഇല്ലാതെ തന്നെ ചോദിക്കാം."
  },
  {
    id: "peace_anxiety",
    exactPhrases: [
      "dua for peace of heart",
      "give me an authentic dua for peace of heart",
      "മനസ്സമാധാനത്തിനുള്ള ദുആ"
    ],
    keywords: [
      "peace", "anxiety", "anxious", "stress", "worried", "worry", "sad", "sadness",
      "depressed", "depression", "panic", "peace of heart", "calm heart", "calm", "relief", "distress",
      "tension", "fear", "overwhelmed", "grief",
      "സമാധാനം", "മനസ്സമാധാനം", "വിഷമം", "സങ്കടം", "ആകുലത", "ഭയം", "ടെൻഷൻ", "സമാധാന",
      "manassamadhanam", "samadhanam", "sankadam", "vishamam"
    ],
    weight: 3,
    en: "**Dua for Peace & Relief from Anxiety**\nاللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ\n*Allahumma inni a'udhu bika minal-hammi wal-hazan.*\n\"O Allah, I seek refuge in You from anxiety and sorrow.\" (Sahih al-Bukhari)\n\nRemember: *\"Verily, in the remembrance of Allah do hearts find rest.\"* (Quran 13:28). Breathe calmly and repeat **Hasbunallahu wa ni'mal Wakeel**.",
    ml: "**മനസ്സമാധാനത്തിനും വിഷമം മാറാനുമുള്ള ദുആ**\nاللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ\n*അല്ലാഹുമ്മ ഇന്നീ അഊദുബിക മിനൽ ഹമ്മി വൽ ഹസൻ.*\n\"അല്ലാഹുവേ, ആകുലതയിൽ നിന്നും സങ്കടത്തിൽ നിന്നും ഞാൻ നിന്നിൽ അഭയം തേടുന്നു.\" (ബുഖാരി)\n\n\"അറിയുക, അല്ലാഹുവിനെ ഓർക്കുന്നതുകൊണ്ടാണ് ഹൃദയങ്ങൾക്ക് സമാധാനം ലഭിക്കുന്നത്.\" (ഖുർആൻ 13:28). **ഹസ്ബുനല്ലാഹു വ നിഅ്മൽ വകീൽ** എന്ന് പതിവായി ചൊല്ലുക."
  },
  {
    id: "bismillah",
    keywords: [
      "bismillah", "bismillahir", "bismi", "basmalah", "benefit of bismillah", "bismillah benefits",
      "ബിസ്മില്ലാഹ്", "ബിസ്മി", "ബിസ്മില്ലാ"
    ],
    weight: 3,
    en: "**Benefits of Saying Bismillah**\nبِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n*Bismillahir-Rahmanir-Rahim* — \"In the name of Allah, the Most Gracious, the Most Merciful.\"\n\nStarting daily tasks with **Bismillah** brings **Barakah (blessing)** into your work, protects the action from Shaytan, and keeps your heart mindful of Allah. Even before eating, driving, or studying, begin with **Bismillah**.",
    ml: "**ബിസ്മില്ലാഹ് ചൊല്ലുന്നതിന്റെ പുണ്യങ്ങൾ**\nبِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n\"പരമകാരുണികനും കരുണാനിധിയുമായ അല്ലാഹുവിന്റെ നാമത്തിൽ.\"\n\nഓരോ നല്ല കാര്യവും **ബിസ്മില്ലാഹ്** ചൊല്ലി തുടങ്ങുന്നത് അതിൽ **ബറക്കത്ത് (അനുഗ്രഹം)** വർദ്ധിപ്പിക്കുകയും ശൈത്താന്റെ ശല്യത്തിൽ നിന്ന് സംരക്ഷണം നൽകുകയും ചെയ്യുന്നു. ഭക്ഷണം കഴിക്കുന്നതിനും പഠനത്തിനും ജോലിക്കും മുമ്പ് ബിസ്മില്ലാഹ് ചൊല്ലുന്നത് സുന്നത്താണ്."
  },
  {
    id: "adhkar",
    keywords: [
      "adhkar", "azkar", "morning dhikr", "evening dhikr", "morning adhkar", "evening adhkar",
      "morning and evening", "subah", "masa", "daily dhikr",
      "രാവിലെയുള്ള ദിക്ർ", "വൈകുന്നേരത്തെ ദിക്ർ", "ദിക്റുകൾ", "അദ്കാർ", "അസ്കാർ", "പ്രഭാത ദിക്ർ", "സായാഹ്ന ദിക്ർ"
    ],
    weight: 3,
    en: "**Essential Morning & Evening Adhkar**\n1. **Ayatul Kursi** (Quran 2:255) — once for protection.\n2. **Surah Al-Ikhlas, Al-Falaq & An-Nas** — 3 times each.\n3. **SubhanAllahi wa bihamdihi** — 100 times for sins to be forgiven.\n4. **Sayyidul Istighfar** — once in the morning and evening.\n\nRecite them after **Fajr** and **Asr/Maghrib** for daily peace and protection.",
    ml: "**രാവിലെയും വൈകുന്നേരവും ചൊല്ലേണ്ട പ്രധാന അദ്കാറുകൾ**\n1. **ആയത്തുൽ കുർസി** (ഖുർആൻ 2:255) — 1 തവണ (സംരക്ഷണത്തിന്).\n2. **സൂറത്തുൽ ഇഖ്‌ലാസ്, ഫലഖ്, നാസ്** — 3 തവണ വീതം.\n3. **സുബ്ഹാനല്ലാഹി വബിഹംദിഹി** — 100 തവണ.\n4. **സയ്യിദുൽ ഇസ്തിഗ്ഫാർ** — രാവിലെയും വൈകുന്നേരവും 1 തവണ.\n\n**ഫജ്ർ** നമസ്കാരത്തിന് ശേഷവും **അസ്ർ/മഗ്‌രിബ്** സമയത്തും ഇവ പതിവാക്കുന്നത് വലിയ സംരക്ഷണവും സമാധാനവും നൽകുന്നു."
  },
  {
    id: "parents_dua",
    exactPhrases: ["dua for parents", "parents dua"],
    keywords: [
      "parent", "parents", "mother", "father", "mom", "dad", "amma", "uppa", "umma", "abba", "baba",
      "മാതാപിതാക്കൾ", "ഉമ്മ", "ഉപ്പ", "മാതാവിന്", "പിതാവിന്", "mathapithakkal"
    ],
    weight: 3,
    en: "**Dua for Parents (Quran 17:24)**\nرَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا\n*Rabbir hamhuma kama rabbayani sagheera.*\n\"My Lord, have mercy upon them as they brought me up when I was small.\"\n\nReciting this Dua regularly—especially after Salah—is one of the best ways to honor your parents, whether living or passed away.",
    ml: "**മാതാപിതാക്കൾക്ക് വേണ്ടിയുള്ള ദുആ (ഖുർആൻ 17:24)**\nرَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا\n*റബ്ബിർ ഹംഹുമാ കമാ റബ്ബയാനീ സഗീറാ.*\n\"എന്റെ രക്ഷിതാവേ, ചെറുപ്പത്തിൽ എന്നെ പോറ്റിവളർത്തിയതുപോലെ അവർ ഇരുവർക്കും നീ കരുണ ചെയ്യേണമേ.\"\n\nഓരോ നിസ്കാരത്തിന് ശേഷവും മാതാപിതാക്കൾക്കായി ഈ ദുആ ചെയ്യുന്നത് വളരെ പുണ്യകരമാണ്."
  },
  {
    id: "travel_dua",
    exactPhrases: ["travel dua", "dua for travel", "journey dua"],
    keywords: [
      "travel", "travelling", "traveling", "journey", "trip", "driving", "drive", "flight", "safar",
      "യാത്ര", "യാത്രാ", "സഫർ", "ഡ്രൈവിംഗ്", "yathra"
    ],
    weight: 3,
    en: "**Authentic Travel Dua (Quran 43:13–14)**\nسُبْحَانَ الَّذِي سَخَّرَ لَنَا هَٰذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ وَإِنَّا إِلَىٰ رَبِّنَا لَمُنقَلِبُونَ\n*Subhanalladhi sakhkhara lana hadha wa ma kunna lahu muqrineen, wa inna ila Rabbina lamunqaliboon.*\n\"Glory be to Him who has subjected this to us, and we could not have subdued it ourselves. And indeed, to our Lord we will surely return.\"",
    ml: "**യാത്രാ ദുആ (ഖുർആൻ 43:13–14)**\nسُبْحَانَ الَّذِي سَخَّرَ لَنَا هَٰذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ وَإِنَّا إِلَىٰ رَبِّنَا لَمُنقَلِبُونَ\n*സുബ്ഹാനല്ലദീ സഖ്ഖറ ലനാ ഹാദാ വമാ കുന്നാ ലഹു മുഖ്‌രിനീൻ, വ ഇന്നാ ഇലാ റബ്ബിനാ ലമുൻഖലിബൂൻ.*\n\"ഇതിനെ ഞങ്ങൾക്ക് അധീനമാക്കിത്തന്നവൻ പരിശുദ്ധനാകുന്നു; ഞങ്ങൾക്ക് ഇതിനെ കീഴ്പ്പെടുത്താൻ കഴിയുമായിരുന്നില്ല. നിശ്ചയമായും ഞങ്ങൾ നമ്മുടെ രക്ഷിതാവിങ്കലേക്കാണ് മടങ്ങുന്നത്.\""
  },
  {
    id: "istighfar",
    exactPhrases: ["istighfar", "dua for forgiveness", "astaghfirullah"],
    keywords: [
      "istighfar", "istigfar", "astaghfirullah", "forgive", "forgiveness", "tawbah", "taubah",
      "repent", "repentance", "sin", "sins", "sayyidul",
      "പൊറുക്കൽ", "പാപമോചനം", "ഇസ്തിഗ്ഫാർ", "തൗബ", "അസ്തഗ്ഫിറുള്ളാഹ്", "പാപം", "porukkal", "maap"
    ],
    weight: 3,
    en: "**Dua for Forgiveness (Istighfar)**\nأَسْتَغْفِرُ اللَّهَ الْعَظِيمَ وَأَتُوبُ إِلَيْهِ\n*Astaghfirullahal-'Azim wa atubu ilayh.*\n\"I seek forgiveness from Allah the Almighty and turn to Him in repentance.\"\n\nRegular Istighfar wipes away sins, opens doors of relief and provision (Quran 71:10–12), and brings tranquility. Aim for **100 times daily**.",
    ml: "**പാപമോചനത്തിനുള്ള ദുആ (ഇസ്തിഗ്ഫാർ)**\nأَسْتَغْفِرُ اللَّهَ الْعَظِيمَ وَأَتُوبُ إِلَيْهِ\n*അസ്തഗ്ഫിറുള്ളാഹൽ അളീം വ അതൂബു ഇലൈഹ്.*\n\"മഹാനായ അല്ലാഹുവിനോട് ഞാൻ പാപമോചനം തേടുകയും അവനിലേക്ക് പശ്ചാത്തപിച്ച് മടങ്ങുകയും ചെയ്യുന്നു.\"\n\nപതിവായി ഇസ്തിഗ്ഫാർ ചൊല്ലുന്നത് പാപങ്ങൾ പൊറുക്കാനും പ്രയാസങ്ങൾ നീങ്ങാനും ഐശ്വര്യം വർദ്ധിക്കാനും കാരണമാകുന്നു (ഖുർആൻ 71:10–12)."
  },
  {
    id: "khushu",
    exactPhrases: [
      "improve focus (khushu) in salah",
      "how can i improve my focus (khushu) in salah?"
    ],
    keywords: [
      "khushu", "focus in salah", "focus in prayer", "concentration in prayer", "concentrate in salah",
      "distracted in prayer", "khushoo", "നമസ്കാരത്തിൽ ശ്രദ്ധ", "നിസ്കാരത്തിൽ ശ്രദ്ധ", "ഖുശൂഅ്", "khushuu"
    ],
    weight: 4,
    en: "**Tips to Improve Focus (Khushu) in Salah**\n1. Pray on time and make **Wudu** calmly, letting go of worldly worries.\n2. Keep your phone on silent and fix your gaze on the spot of **Sujud**.\n3. Reflect on the meaning of **Surah Al-Fatihah** as a direct conversation with Allah.\n4. Slow down each posture—pause calmly in **Ruku** and **Sujud**.\n5. Pray each Salah as if it might be your last.",
    ml: "**നിസ്കാരത്തിൽ ശ്രദ്ധ (ഖുശൂഅ്) വർദ്ധിപ്പിക്കാനുള്ള മാർഗ്ഗങ്ങൾ**\n1. സമയനിഷ്ഠയോടെ ശാന്തമായി **വുളൂഅ്** ചെയ്ത് നിസ്കാരത്തിന് തയ്യാറെടുക്കുക.\n2. ഫോൺ സൈലന്റാക്കി, സുജൂദ് ചെയ്യുന്ന സ്ഥലത്ത് ദൃഷ്ടി ഉറപ്പിക്കുക.\n3. **സൂറത്തുൽ ഫാതിഹ** അർത്ഥം ഓർത്തുകൊണ്ട് അല്ലാഹുവിനോട് സംസാരിക്കുന്ന പോലെ ഓതുക.\n4. **റുകൂഇലും സുജൂദിലും** ധൃതി കാണിക്കാതെ ശാന്തമായി നിൽക്കുക."
  },
  {
    id: "prayer_steps",
    exactPhrases: ["prayer steps", "how to pray", "how to pray salah", "salah steps"],
    keywords: [
      "prayer steps", "steps of prayer", "steps of salah", "how to pray", "salah", "salat",
      "namaz", "niskaram", "namaskaram", "ruku", "sujud", "tashahhud", "wudu", "ablution",
      "നിസ്കാരം", "നിസ്കാര രീതി", "വുളൂഅ്", "നമസ്കാരം", "റുകൂഅ്", "സുജൂദ്", "നിസ്കാര"
    ],
    weight: 2,
    en: "**Basic Steps of Salah (Prayer)**\n1. Perform **Wudu**, face the **Qibla**, and make your intention (Niyyah) in your heart.\n2. Raise hands and say **Allahu Akbar** (Takbiratul Ihram).\n3. Recite **Surah Al-Fatihah** and a short Surah (in the first two Rak'ahs).\n4. Bow in **Ruku** (*Subhana Rabbiyal-Azim* ×3), then stand saying *Sami'Allahu liman hamidah, Rabbana lakal-hamd*.\n5. Perform two **Sujud** (*Subhana Rabbiyal-A'la* ×3), sitting briefly between them.\n6. In the final Rak'ah, recite **Tashahhud**, **Salawat**, and end with **Taslim** (*Assalamu Alaikum wa Rahmatullah*).",
    ml: "**നിസ്കാരത്തിന്റെ (സ്വലാത്ത്) പ്രധാന ഘട്ടങ്ങൾ**\n1. **വുളൂഅ്** ചെയ്ത് **ഖിബ്‌ല**ക്ക് അഭിമുഖമായി നിന്ന് ഹൃദയത്തിൽ നിയ്യത്ത് വയ്ക്കുക.\n2. കൈകൾ ഉയർത്തി **അല്ലാഹു അക്ബർ** (തക്ബീറത്തുൽ ഇഹ്റാം) ചൊല്ലുക.\n3. **സൂറത്തുൽ ഫാതിഹ**യും ചെറിയ ഒരു സൂറത്തും (ആദ്യ രണ്ട് റക്അത്തിൽ) ഓതുക.\n4. **റുകൂഅ്** ചെയ്ത് *സുബ്ഹാന റബ്ബിയൽ അളീം* (3 തവണ) ചൊല്ലി നിവർന്ന് *സമിഅല്ലാഹു ലിമൻ ഹമിദഹ്, റബ്ബനാ ലകൽ ഹംദ്* ചൊല്ലുക.\n5. രണ്ട് **സുജൂദ്** (*സുബ്ഹാന റബ്ബിയൽ അഅ്ലാ* 3 തവണ) നിർവഹിക്കുക.\n6. അവസാന റക്അത്തിൽ **അത്തഹിയ്യാത്ത്**, **സ്വലാത്ത്** ഓതി ഇരുവശത്തേക്കും **സലാം** വീട്ടുക."
  },
  {
    id: "durood",
    exactPhrases: ["durood", "salawat", "durood benefits", "salawat benefits"],
    keywords: [
      "durood", "durud", "salawat", "swalat", "swalath", "darood", "ibrahimiyyah",
      "prophet blessing", "blessings on prophet",
      "സ്വലാത്ത്", "ദുറൂദ്", "ദുരൂദ്", "നബി", "salath"
    ],
    weight: 3,
    en: "**Durood / Salawat & Its Benefits**\nاللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ\n*Allahumma salli 'ala Muhammadin wa 'ala ali Muhammad.*\n\"O Allah, send peace and blessings upon Muhammad and the family of Muhammad.\"\n\nThe Prophet (peace be upon him) said: *\"Whoever sends one blessing upon me, Allah sends ten blessings upon him.\"* (Sahih Muslim). It removes worries and is especially rewarding on Fridays.",
    ml: "**സ്വലാത്തും (ദുറൂദ്) അതിന്റെ പുണ്യങ്ങളും**\nاللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ\n*അല്ലാഹുമ്മ സ്വല്ലി അലാ മുഹമ്മദിൻ വ അലാ ആലി മുഹമ്മദ്.*\n\"അല്ലാഹുവേ, മുഹമ്മദ് നബി(സ)ക്കും കുടുംബത്തിനും നീ കാരുണ്യവും അനുഗ്രഹവും വർഷിക്കേണമേ.\"\n\nഒരു തവണ നബി(സ)യുടെ മേൽ സ്വലാത്ത് ചൊല്ലുന്നവന് അല്ലാഹു പത്ത് അനുഗ്രഹങ്ങൾ നൽകുന്നതാണ് (സ്വഹീഹ് മുസ്ലിം). വെള്ളിയാഴ്ചകളിൽ ഇത് വർദ്ധിപ്പിക്കുന്നത് വളരെ പുണ്യമാണ്."
  },
  {
    id: "daily_reminder",
    exactPhrases: [
      "daily spiritual reminder",
      "share a short spiritual reminder for today",
      "spiritual reminder"
    ],
    keywords: [
      "reminder", "daily reminder", "spiritual reminder", "motivation", "naseehat",
      "inspire", "inspiration", "quote", "ഓർമ്മപ്പെടുത്തൽ", "ഉപദേശം", "പ്രചോദനം"
    ],
    weight: 3,
    getReply(isMalayalam) {
      const idx = new Date().getDate() % DAILY_REMINDERS.length;
      return isMalayalam ? DAILY_REMINDERS[idx].ml : DAILY_REMINDERS[idx].en;
    }
  },
  {
    id: "work_study_dua",
    exactPhrases: [
      "dua before work or study",
      "what is a good dua before starting work or study?"
    ],
    keywords: [
      "dua for study", "before study", "study dua", "exam dua", "dua for exam", "exams", "exam",
      "dua for work", "before work", "work dua", "starting work", "job dua", "dua for job",
      "business dua", "dua for business", "interview dua", "job interview",
      "knowledge dua", "dua for knowledge", "rabbi zidni", "rizq", "dua for rizq",
      "പഠനത്തിന്", "പഠന ദുആ", "പരീക്ഷാ ദുആ", "പരീക്ഷ", "ജോലിക്ക്", "ജോലി ദുആ", "ബിസിനസ് ദുആ", "റിസ്ഖ്", "padanam dua", "joli dua"
    ],
    weight: 3,
    en: "**Dua Before Work or Study**\nرَبِّ زِدْنِي عِلْمًا\n*Rabbi zidni 'ilma.* — \"My Lord, increase me in knowledge.\" (Quran 20:114)\n\nAnd for blessed work & provision:\nاللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا وَرِزْقًا طَيِّبًا وَعَمَلًا مُتَقَبَّلًا\n*Allahumma inni as'aluka 'ilman nafi'an, wa rizqan tayyiban, wa 'amalan mutaqabbalan.*\n\"O Allah, I ask You for beneficial knowledge, goodly provision, and accepted deeds.\"",
    ml: "**പഠനത്തിനും ജോലിക്കും മുമ്പുള്ള ദുആ**\nرَبِّ زِدْنِي عِلْمًا\n*റബ്ബി സിദ്നീ ഇൽമാ.* — \"എന്റെ രക്ഷിതാവേ, എനിക്ക് വിജ്ഞാനം വർദ്ധിപ്പിച്ചു തരേണമേ.\" (ഖുർആൻ 20:114)\n\nഉപകാരപ്രദമായ അറിവിനും നല്ല ഉപജീവനത്തിനും:\n*അല്ലാഹുമ്മ ഇന്നീ അസ്അലുക ഇൽമൻ നാഫിഅൻ, വ റിസ്ഖൻ ത്വയ്യിബൻ, വ അമലൻ മുതഖബ്ബലൻ.*"
  },
  {
    id: "sleep_dua",
    keywords: [
      "sleep", "sleeping", "bedtime", "night dua", "insomnia", "wake up", "morning wake",
      "ഉറക്കം", "ഉറങ്ങാൻ", "രാത്രി", "urakkam"
    ],
    weight: 3,
    en: "**Dua Before Sleeping**\nبِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا\n*Bismika Allahumma amutu wa ahya.*\n\"In Your name, O Allah, I die and I live.\" (Sahih al-Bukhari)\n\nTip: Recite **Ayatul Kursi** and the **3 Quls** (Al-Ikhlas, Al-Falaq, An-Nas) before sleep for peaceful rest and protection through the night.",
    ml: "**ഉറങ്ങാൻ കിടക്കുമ്പോഴുള്ള ദുആ**\nبِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا\n*ബിസ്മികല്ലാഹുമ്മ അമൂതു വ അഹ്യാ.*\n\"അല്ലാഹുവേ, നിന്റെ നാമത്തിൽ ഞാൻ മരിക്കുകയും ജീവിക്കുകയും ചെയ്യുന്നു.\" (ബുഖാരി)\n\nഉറങ്ങുന്നതിന് മുമ്പ് **ആയത്തുൽ കുർസി**യും **3 ഖുൽ** സൂറത്തുകളും ഓതുന്നത് നല്ല സംരക്ഷണം നൽകുന്നു."
  },
  {
    id: "food_dua",
    keywords: [
      "before eating", "after eating", "before meal", "after meal", "food dua", "meal dua",
      "eating dua", "dua for food", "dua before food", "dua after food",
      "ഭക്ഷണത്തിന് മുമ്പ്", "ഭക്ഷണത്തിന് ശേഷം", "ഭക്ഷണം ദുആ", "ആഹാര ദുആ", "bhakshanam dua"
    ],
    weight: 3,
    en: "**Duas Before & After Eating**\nBefore eating: **بِسْمِ اللَّهِ** (*Bismillah* — \"In the name of Allah\").\nIf you forget: *Bismillahi awwalahu wa akhirahu.*\n\nAfter eating: **الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنَا وَسَقَانَا وَجَعَلَنَا مُسْلِمِينَ**\n*Alhamdulillahilladhi at'amana wa saqana wa ja'alana muslimeen.*\n\"All praise is due to Allah who fed us, gave us drink, and made us Muslims.\"",
    ml: "**ഭക്ഷണത്തിന് മുമ്പും ശേഷവുമുള്ള ദുആ**\nഭക്ഷണത്തിന് മുമ്പ്: **بِسْمِ اللَّهِ** (*ബിസ്മില്ലാഹ്* — \"അല്ലാഹുവിന്റെ നാമത്തിൽ\").\nമറന്നുപോയാൽ: *ബിസ്മില്ലാഹി അവ്വലഹു വ ആഖിറഹു.*\n\nഭക്ഷണത്തിന് ശേഷം: **അൽഹംദുലില്ലാഹില്ലദീ അത്അമനാ വ സഖാനാ വ ജഅലനാ മുസ്‌ലിമീൻ** — \"ഞങ്ങൾക്ക് ഭക്ഷണവും വെള്ളവും നൽകുകയും ഞങ്ങളെ മുസ്‌ലിംകളാക്കുകയും ചെയ്ത അല്ലാഹുവിനാണ് സർവ്വ സ്തുതിയും.\""
  },
  {
    id: "shifa_dua",
    keywords: [
      "sick", "illness", "health", "shifa", "heal", "healing", "pain", "disease", "cure", "hospital",
      "രോഗം", "രോഗശമനം", "ശമനം", "വേദന", "ആരോഗ്യം", "ഷിഫ", "rogam"
    ],
    weight: 3,
    en: "**Dua for Healing & Good Health (Shifa)**\nاللَّهُمَّ رَبَّ النَّاسِ أَذْهِبِ الْبَاسَ اشْفِ أَنْتَ الشَّافِي\n*Allahumma Rabban-nas, adhhibil-ba's, ishfi antash-Shafi.*\n\"O Allah, Lord of mankind, remove the hardship and heal; You are the Healer.\" (Sahih al-Bukhari)\n\nMay Allah grant complete Shifa and lasting good health.",
    ml: "**രോഗശമനത്തിനും ആരോഗ്യത്തിനുമുള്ള ദുആ (ഷിഫ)**\nاللَّهُمَّ رَبَّ النَّاسِ أَذْهِبِ الْبَاسَ اشْفِ أَنْتَ الشَّافِي\n*അല്ലാഹുമ്മ റബ്ബന്നാസ്, അദ്ഹിബിൽ ബഅ്സ്, ഇശ്ഫി അൻതശ്ശാഫീ.*\n\"മനുഷ്യരുടെ രക്ഷിതാവായ അല്ലാഹുവേ, ഈ പ്രയാസം നീക്കി സുഖപ്പെടുത്തേണമേ; നീയാണ് യഥാർത്ഥ ശമനം നൽകുന്നവൻ.\" (ബുഖാരി)"
  },
  {
    id: "protection_dua",
    keywords: [
      "protection", "evil eye", "hasad", "ayatul kursi", "ayat ul kursi", "3 quls", "qul", "safety", "safe",
      "സംരക്ഷണം", "ആയത്തുൽ കുർസി", "കണ്ണേറ്", "രക്ഷ", "സൂക്ഷ്മത"
    ],
    weight: 3,
    en: "**Dua for Protection**\nRecite **Ayatul Kursi** (Quran 2:255) and **Surah Al-Ikhlas, Al-Falaq, and An-Nas** morning, evening, and before bed.\n\nQuick shield Dua:\nبِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ\n*Bismillahilladhi la yadurru ma'asmihi shay'un fil-ardi wa la fis-sama'i wa Huwas-Sami'ul-'Alim.* (3 times morning & evening)",
    ml: "**സംരക്ഷണത്തിനുള്ള ദുആ**\nരാവിലെയും വൈകുന്നേരവും ഉറങ്ങാൻ നേരവും **ആയത്തുൽ കുർസി**യും **3 ഖുൽ സൂറത്തുകളും** (ഇഖ്‌ലാസ്, ഫലഖ്, നാസ്) ഓതുക.\n\nപ്രധാന സംരക്ഷണ ദിക്ർ:\n*ബിസ്മില്ലാഹില്ലദീ ലാ യളുർറു മഅസ്മിഹി ശൈഉൻ ഫിൽ അർളി വലാ ഫിസ്സമാഇ വ ഹുവസ്സമീഉൽ അലീം.* (രാവിലെയും വൈകുന്നേരവും 3 തവണ)"
  },
  {
    id: "masjid_dua",
    keywords: [
      "masjid", "mosque", "enter mosque", "leave mosque", "entering masjid", "leaving masjid",
      "പള്ളി", "മസ്ജിദ്", "പള്ളിയിൽ പ്രവേശിക്കുന്ന", "palli"
    ],
    weight: 3,
    en: "**Duas for Entering & Leaving the Masjid**\nEntering (right foot first): اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ (*Allahummaftah li abwaba rahmatik*) — \"O Allah, open for me the gates of Your mercy.\"\n\nLeaving (left foot first): اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ (*Allahumma inni as'aluka min fadlik*) — \"O Allah, I ask You from Your bounty.\"",
    ml: "**പള്ളിയിൽ പ്രവേശിക്കുമ്പോഴും ഇറങ്ങുമ്പോഴുമുള്ള ദുആ**\nപ്രവേശിക്കുമ്പോൾ (വലതു കാൽ): *അല്ലാഹുമ്മഫ്തഹ് ലീ അബ്വാബ റഹ്മതിക* — \"അല്ലാഹുവേ, നിന്റെ കാരുണ്യത്തിന്റെ വാതിലുകൾ എനിക്കായി തുറന്നു തരേണമേ.\"\n\nപുറത്തിറങ്ങുമ്പോൾ (ഇടതു കാൽ): *അല്ലാഹുമ്മ ഇന്നീ അസ്അലുക മിൻ ഫള്‌ലിക* — \"അല്ലാഹുവേ, നിന്റെ ഔദാര്യത്തിൽ നിന്ന് ഞാൻ നിന്നോട് ചോദിക്കുന്നു.\""
  },
  {
    id: "sabr_patience",
    keywords: [
      "patience", "sabr", "hardship", "difficult", "trial", "test", "tawakkul", "trust in allah", "gratitude", "shukr", "thankful",
      "ക്ഷമ", "സബ്ർ", "തവക്കുൽ", "നന്ദി", "ശുക്ർ", "പ്രയാസം", "ബുദ്ധിമുട്ട്"
    ],
    weight: 2,
    en: "**Patience (Sabr) & Trust in Allah**\n*\"Indeed, Allah is with the patient.\"* (Quran 2:153)\nEvery trial carries hidden mercy and forgiveness. Say **Alhamdulillah** in ease, **Inna lillahi wa inna ilayhi raji'un** in hardship, and renew your **Tawakkul**—do your best and leave the outcome to Allah.",
    ml: "**ക്ഷമയും (സബ്ർ) അല്ലാഹുവിൽ ഭരമേൽപ്പിക്കലും**\n\"നിശ്ചയമായും അല്ലാഹു ക്ഷമിക്കുന്നവരോടൊപ്പമാണ്.\" (ഖുർആൻ 2:153)\nഓരോ പരീക്ഷണത്തിലും അല്ലാഹുവിന്റെ കാരുണ്യവും പാപമോചനവുമുണ്ട്. സന്തോഷത്തിൽ **അൽഹംദുലില്ലാഹ്** എന്നും പ്രയാസത്തിൽ **ഇന്നാ ലില്ലാഹി വ ഇന്നാ ഇലൈഹി റാജിഊൻ** എന്നും ചൊല്ലി ക്ഷമ കൈക്കൊള്ളുക."
  },
  {
    id: "tasbeeh_dhikr",
    keywords: [
      "tasbeeh", "tasbih", "subhanallah", "alhamdulillah", "allahu akbar", "dhikr benefits", "zikr", "dikr",
      "തസ്ബീഹ്", "സുബ്ഹാനല്ലാഹ്", "അൽഹംദുലില്ലാഹ്", "അല്ലാഹു അക്ബർ", "ദിക്റിന്റെ പുണ്യം"
    ],
    weight: 2,
    en: "**Benefits of Tasbeeh Fatimah (After Salah)**\nRecite **SubhanAllah** (33×), **Alhamdulillah** (33×), and **Allahu Akbar** (34×) after every obligatory prayer.\n\nThis lightweight dhikr brings immense spiritual reward, eases tiredness, fills the heart with gratitude, and forgives minor sins (Sahih Muslim).",
    ml: "**തസ്ബീഹ് ചൊല്ലുന്നതിന്റെ പുണ്യം (നിസ്കാര ശേഷം)**\nഓരോ ഫർള് നിസ്കാരത്തിന് ശേഷവും **സുബ്ഹാനല്ലാഹ്** (33), **അൽഹംദുലില്ലാഹ്** (33), **അല്ലാഹു അക്ബർ** (34) എന്നീ ക്രമത്തിൽ ചൊല്ലുന്നത് വളരെ പുണ്യകരമാണ്.\n\nഇത് മനസ്സിന് സമാധാനവും ഉന്മേഷവും നൽകുകയും ചെറിയ പാപങ്ങൾ പൊറുക്കപ്പെടാൻ കാരണമാകുകയും ചെയ്യുന്നു (സ്വഹീഹ് മുസ്ലിം)."
  },
  {
    id: "quran_sadaqah",
    keywords: [
      "quran benefit", "reading quran", "quran recitation", "tilawah", "sadaqah", "charity", "zakat",
      "ഖുർആൻ", "ഖുർആൻ പാരായണം", "സ്വദഖ", "സദഖ", "ദാനം", "സകാത്ത്"
    ],
    weight: 2,
    en: "**Virtues of Quran & Sadaqah**\n• Reading the **Quran** earns **10 rewards for every single letter** recited (Tirmidhi). Even 5–10 verses daily builds a lasting habit.\n• **Sadaqah (charity)** never decreases wealth—even a sincere smile or kind word counts as charity in Islam.",
    ml: "**ഖുർആൻ പാരായണത്തിന്റെയും ദാനത്തിന്റെയും (സ്വദഖ) പുണ്യം**\n• **ഖുർആൻ** ഓതുന്ന ഓരോ അക്ഷരത്തിനും **10 നന്മകൾ** ലഭിക്കും (തിർമിദി). ദിവസവും കുറച്ച് ആയത്തുകളെങ്കിലും ഓതുന്നത് പതിവാക്കുക.\n• **സ്വദഖ** ഒരിക്കലും സമ്പത്ത് കുറയ്ക്കില്ല—സഹോദരനോട് പുഞ്ചിരിക്കുന്നതും നല്ല വാക്ക് പറയുന്നതും സ്വദഖയാണ്."
  }
];

function isPlaceholderKey(key) {
  const cleaned = String(key || "").trim();
  return !cleaned || cleaned === PLACEHOLDER_API_KEY;
}

function isMalayalamText(text) {
  const str = String(text || "");
  return /[\u0D00-\u0D7F]/.test(str) || /\b(malayalam|manglish)\b/i.test(str);
}

function normalizeQuery(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[?!.,;:"'“”’()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeyword(normalizedQuery, keyword) {
  const kw = normalizeQuery(keyword);
  if (!kw) return false;

  // For Malayalam / non-ASCII scripts or multi-word phrases, substring matching works naturally
  if (/[^\x00-\x7F]/.test(kw) || kw.includes(" ")) {
    return normalizedQuery.includes(kw);
  }

  // For single ASCII words, match word boundaries to avoid false positives (e.g. "sin" inside "business")
  const regex = new RegExp(`\\b${escapeRegex(kw)}\\b`, "i");
  return regex.test(normalizedQuery);
}

function findOfflineEntry(query) {
  const normalized = normalizeQuery(query);
  if (!normalized) return null;

  // 1. Exact phrase match (instant 100% hit for quick prompts & greetings)
  for (const entry of OFFLINE_KNOWLEDGE_BASE) {
    if (Array.isArray(entry.exactPhrases)) {
      for (const phrase of entry.exactPhrases) {
        if (normalized === normalizeQuery(phrase)) {
          return entry;
        }
      }
    }
  }

  // 2. Weighted keyword scoring
  let bestEntry = null;
  let bestScore = 0;

  for (const entry of OFFLINE_KNOWLEDGE_BASE) {
    let score = 0;
    for (const kw of entry.keywords || []) {
      if (matchesKeyword(normalized, kw)) {
        const kwLen = kw.trim().length;
        score += (entry.weight || 2) + (kwLen >= 8 || kw.includes(" ") ? 2 : 0);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestScore > 0 ? bestEntry : null;
}

function buildFallbackResponse(prompt, reason = "offline") {
  const isMl = isMalayalamText(prompt);

  if (isMl) {
    const header =
      reason === "timeout"
        ? "നെറ്റ്‌വർക്ക് വേഗത കുറവായതിനാൽ ഇപ്പോൾ ഓൺലൈൻ മറുപടി ലഭിക്കാൻ സമയമെടുക്കുന്നു."
        : "ഇപ്പോൾ ഇന്റർനെറ്റ് കണക്ഷൻ ലഭ്യമല്ലാത്തതിനാൽ പൊതുവായ ഒരു ഇസ്‌ലാമിക ഓർമ്മപ്പെടുത്തൽ താഴെ നൽകുന്നു.";

    return `**${header}**\n\nനിങ്ങളുടെ മനസ്സിലെ ചോദ്യത്തിന് അല്ലാഹു എളുപ്പവും വ്യക്തതയും നൽകട്ടെ. ദയവായി **സുബ്ഹാനല്ലാഹ്, അൽഹംദുലില്ലാഹ്, അസ്തഗ്ഫിറുള്ളാഹ്** എന്ന് ചൊല്ലി ഇന്റർനെറ്റ് കണക്ഷൻ ലഭിക്കുമ്പോൾ വീണ്ടും ശ്രമിക്കുക.\n\n*ഓഫ്‌ലൈനിൽ ലഭ്യമായ വിഷയങ്ങൾ:* സമാധാനം/വിഷമം, ബിസ്മില്ലാഹ്, മാതാപിതാക്കൾ, യാത്ര, ഇസ്തിഗ്ഫാർ, നിസ്കാരം, സ്വലാത്ത്, പഠനം/ജോലി ദുആ.`;
  }

  const header =
    reason === "timeout"
      ? "The connection is a little slow right now, so here is a brief offline reminder instead."
      : "I am currently offline or unable to reach the AI service right now, so here is a brief Islamic reminder.";

  return `**${header}**\n\nKeep your heart calm with **Istighfar** (*Astaghfirullah*) and trust in Allah's guidance—He knows what is in your heart even when words are brief. Please try again in a moment for a live answer, or consult a qualified local scholar for specific rulings.\n\n*Available instantly offline:* Peace/Anxiety Dua, Bismillah, Morning/Evening Adhkar, Parents Dua, Travel Dua, Istighfar, Prayer Steps, Durood/Salawat, and Work/Study Dua.`;
}

function getGenerationConfig() {
  return {
    maxOutputTokens: 250,
    thinkingConfig: {
      thinkingLevel: "LOW"
    }
  };
}

function buildContents(history, cleanPrompt) {
  const recentHistory = Array.isArray(history) ? history.slice(-6) : [];
  const rawTurns = [];

  for (const msg of recentHistory) {
    if (!msg || typeof msg.text !== "string") continue;
    const role = msg.role === "model" ? "model" : "user";
    const text = sanitizeMultilineText(msg.text, 1000);
    if (text) rawTurns.push({ role, text });
  }

  rawTurns.push({ role: "user", text: cleanPrompt });

  const contents = [];
  for (const turn of rawTurns) {
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text += `\n\n${turn.text}`;
    } else {
      contents.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }
  return contents;
}

function extractReplyText(data) {
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts;
  const replyText = Array.isArray(parts)
    ? parts
        .filter(p => p && !p.thought && typeof p.text === "string")
        .map(p => p.text)
        .join("")
    : "";

  return sanitizeMultilineText(replyText, 4000);
}

export const AiService = {
  /**
   * Returns any custom admin key saved in LocalStorage, or empty string.
   */
  getCustomApiKey() {
    return String(Storage.getGeminiApiKey() || "").trim();
  },

  /**
   * Returns the active Gemini API key (custom admin override if set, else built-in default).
   */
  getApiKey() {
    const customKey = this.getCustomApiKey();
    return customKey || DEFAULT_API_KEY;
  },

  hasCustomApiKey() {
    return Boolean(this.getCustomApiKey());
  },

  setApiKey(apiKey) {
    const cleaned = String(apiKey || "").trim();
    if (!cleaned) {
      Storage.clearGeminiApiKey();
      return "";
    }
    Storage.saveGeminiApiKey(cleaned);
    return cleaned;
  },

  clearApiKey() {
    Storage.clearGeminiApiKey();
  },

  /**
   * Always ready for clients thanks to the built-in offline knowledge base and default key.
   */
  hasApiKey() {
    return Boolean(this.getApiKey());
  },

  /**
   * Synchronously checks the built-in English & Malayalam offline knowledge base (0ms).
   * Returns the formatted answer string, or null if not found locally.
   */
  getOfflineResponse(prompt) {
    const cleanPrompt = sanitizeMultilineText(prompt, 1500);
    if (!cleanPrompt) return null;

    const entry = findOfflineEntry(cleanPrompt);
    if (!entry) return null;

    const isMl = isMalayalamText(cleanPrompt);
    if (typeof entry.getReply === "function") {
      return entry.getReply(isMl);
    }
    return isMl ? entry.ml : entry.en;
  },

  /**
   * Answers instantly (0ms) from the offline database if matched;
   * otherwise uses a fast, concise Gemini 3.5 Flash call with graceful offline fallback.
   */
  async askIslamicCompanion(prompt, history = []) {
    const cleanPrompt = sanitizeMultilineText(prompt, 1500);
    if (!cleanPrompt) {
      return buildFallbackResponse("", "offline");
    }

    // 1. Instant 0ms offline lookup (zero internet, zero timeout)
    const offlineReply = this.getOfflineResponse(cleanPrompt);
    if (offlineReply) {
      return offlineReply;
    }

    // 2. Skip network call immediately when browser reports offline
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return buildFallbackResponse(cleanPrompt, "offline");
    }

    // 3. Skip network call gracefully if key is still the placeholder
    const apiKey = this.getApiKey();
    if (isPlaceholderKey(apiKey)) {
      return buildFallbackResponse(cleanPrompt, "offline");
    }

    // 4. Fast single-shot Gemini 3.5 Flash call (short prompt + maxOutputTokens: 250)
    const controller = new AbortController();
    let didTimeout = false;
    const timeoutId = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
      const payload = {
        systemInstruction: {
          parts: [{ text: ISLAMIC_SYSTEM_INSTRUCTION }]
        },
        contents: buildContents(history, cleanPrompt),
        generationConfig: getGenerationConfig()
      };

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        console.warn(`[AiService] Gemini HTTP ${response.status}; using graceful fallback.`);
        return buildFallbackResponse(cleanPrompt, "offline");
      }

      const data = await response.json();
      const reply = extractReplyText(data);
      if (!reply) {
        return buildFallbackResponse(cleanPrompt, "offline");
      }

      return reply;
    } catch (err) {
      if (didTimeout) {
        console.warn(`[AiService] Request timed out after ${REQUEST_TIMEOUT_MS}ms; using graceful fallback.`);
        return buildFallbackResponse(cleanPrompt, "timeout");
      }
      console.warn("[AiService] Network/API fallback triggered:", err?.name || "Error");
      return buildFallbackResponse(cleanPrompt, "offline");
    } finally {
      clearTimeout(timeoutId);
    }
  }
};
