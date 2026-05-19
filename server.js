const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const crypto = require('crypto');
const https = require('https');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'gjuha-jwt-secret-2025-xK9mP2';
const TG_TOKEN = '8637697701:AAH9l4BHTt7UMPv1TuRY-6BXHLrGquI16-4';
const TG_CHAT  = '1613742845';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
const ttsDir  = path.join(__dirname, 'tts-cache');
if (!fs.existsSync(ttsDir))  fs.mkdirSync(ttsDir,  { recursive: true });
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'gjuha.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    avatar TEXT DEFAULT '🧑',
    paid INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS languages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, code TEXT UNIQUE NOT NULL, flag TEXT NOT NULL,
    description TEXT, active INTEGER DEFAULT 1, sort_order INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS levels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    language_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
    description TEXT, color TEXT DEFAULT '#6366f1', sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (language_id) REFERENCES languages(id)
  );
  CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level_id INTEGER NOT NULL, title_sq TEXT NOT NULL, title_en TEXT NOT NULL,
    description TEXT, emoji TEXT DEFAULT '📚', sort_order INTEGER DEFAULT 0,
    xp_reward INTEGER DEFAULT 25, FOREIGN KEY (level_id) REFERENCES levels(id)
  );
  CREATE TABLE IF NOT EXISTS vocabulary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL, word TEXT NOT NULL, translation TEXT NOT NULL,
    pronunciation TEXT, emoji TEXT DEFAULT '📝', example TEXT, example_translation TEXT,
    sort_order INTEGER DEFAULT 0, FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS grammar_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
    examples TEXT, FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL, type TEXT NOT NULL, question TEXT NOT NULL,
    options TEXT, correct_answer TEXT NOT NULL, explanation TEXT,
    sort_order INTEGER DEFAULT 0, FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS user_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, lesson_id INTEGER NOT NULL,
    completed INTEGER DEFAULT 0, score INTEGER DEFAULT 0,
    xp_earned INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0,
    completed_at DATETIME,
    UNIQUE(user_id, lesson_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS user_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE NOT NULL,
    total_xp INTEGER DEFAULT 0, streak_days INTEGER DEFAULT 0,
    last_activity DATE, lessons_completed INTEGER DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS app_installs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER, platform TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, amount REAL DEFAULT 5.00,
    method TEXT DEFAULT 'cash', status TEXT DEFAULT 'pending',
    telegram_message_id INTEGER, notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL
  );
`);

// migrations – safe to run multiple times
['ALTER TABLE users ADD COLUMN paid INTEGER DEFAULT 0',
 'ALTER TABLE user_stats ADD COLUMN last_active DATETIME'].forEach(sql => {
  try { db.exec(sql); } catch {}
});

// ─── TELEGRAM ─────────────────────────────────────────────────────────────────
function tgSend(text, extra = {}) {
  return new Promise(resolve => {
    const body = JSON.stringify({ chat_id: TG_CHAT, text, parse_mode: 'HTML', ...extra });
    const req = https.request({
      hostname: 'api.telegram.org',
      path: `/bot${TG_TOKEN}/sendMessage`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve({}); } }); });
    req.on('error', () => resolve({}));
    req.write(body); req.end();
  });
}

// ─── SEED ENGLISH A1 ─────────────────────────────────────────────────────────
function seedData() {
  if (db.prepare('SELECT COUNT(*) as c FROM languages').get().c > 0) return;

  const lang = db.prepare('INSERT INTO languages (name,code,flag,description,sort_order) VALUES (?,?,?,?,?)').run('Anglisht','en','🇬🇧','Mëso anglisht nga shqipja',1);
  const langId = lang.lastInsertRowid;

  const lvls = [
    {code:'A1',name:'Fillestar',description:'Bazat e gjuhës angleze',color:'#22c55e',order:1},
    {code:'A2',name:'Fillestar i Avancuar',description:'Zgjerimi i bazave',color:'#3b82f6',order:2},
    {code:'B1',name:'Mesatar',description:'Komunikim i pavarur',color:'#8b5cf6',order:3},
    {code:'B2',name:'Mesatar i Avancuar',description:'Rrjedhshmëri',color:'#f59e0b',order:4},
    {code:'C1',name:'i Avancuar',description:'Njohuri të thella',color:'#ef4444',order:5},
    {code:'C2',name:'Ekspert',description:'Zotërim i plotë',color:'#ec4899',order:6},
  ];
  const insLvl = db.prepare('INSERT INTO levels (language_id,code,name,description,color,sort_order) VALUES (?,?,?,?,?,?)');
  for (const l of lvls) insLvl.run(langId,l.code,l.name,l.description,l.color,l.order);
  const a1Id = db.prepare("SELECT id FROM levels WHERE code='A1' AND language_id=?").get(langId).id;

  const insLesson = db.prepare('INSERT INTO lessons (level_id,title_sq,title_en,description,emoji,sort_order,xp_reward) VALUES (?,?,?,?,?,?,?)');
  const insVocab  = db.prepare('INSERT INTO vocabulary (lesson_id,word,translation,emoji,example,example_translation,sort_order) VALUES (?,?,?,?,?,?,?)');
  const insGram   = db.prepare('INSERT INTO grammar_notes (lesson_id,title,content,examples) VALUES (?,?,?,?)');
  const insEx     = db.prepare('INSERT INTO exercises (lesson_id,type,question,options,correct_answer,explanation,sort_order) VALUES (?,?,?,?,?,?,?)');

  const addLesson = (data, order, levelId) => {
    const r = insLesson.run(levelId||a1Id, data.sq, data.en, data.desc, data.emoji, order, 25);
    const lid = r.lastInsertRowid;
    data.vocab.forEach((v,i) => insVocab.run(lid,v[0],v[1],v[2]||'📝',v[3]||'',v[4]||'',i));
    if (data.gram) insGram.run(lid, data.gram[0], data.gram[1], data.gram[2]||'');
    data.ex.forEach((e,i) => insEx.run(lid,e[0],e[1],JSON.stringify(e[2]),e[3],e[4]||'',i));
    return lid;
  };

  addLesson({sq:'Përshëndetjet',en:'Greetings',desc:'Mëso si të përshëndesësh në anglisht',emoji:'👋',
    vocab:[['Hello','Përshëndetje','👋','Hello! How are you?','Përshëndetje! Si jeni?'],['Hi','Hej','😊','Hi there!','Hej ti!'],['Good morning','Mirëmëngjes','🌅','Good morning!','Mirëmëngjes!'],['Good afternoon','Mirëdita','☀️','Good afternoon.','Mirëdita.'],['Good evening','Mirëmbrëma','🌆','Good evening, sir.','Mirëmbrëma, zotëri.'],['Good night','Natën e mirë','🌙','Good night!','Natën e mirë!'],['Goodbye','Mirupafshim','🤝','Goodbye!','Mirupafshim!'],['Thank you','Faleminderit','🙏','Thank you!','Faleminderit!'],['Please','Ju lutem','🤲','Please help me.','Ju lutem ndihmomë.'],['Sorry','Më falni','😔','I am sorry.','Më falni.'],["You're welcome","S'ka përse",'😊',"You're welcome!","S'ka përse!"],['Excuse me','Më falni','🙋','Excuse me!','Më falni!']],
    gram:['Përshëndetjet sipas kohës','Good morning (deri 12:00)\nGood afternoon (12-18h)\nGood evening (mbrëmje)\nGood night (natë/largim)\nHello dhe Hi gjatë gjithë ditës.','Hello = Përshëndetje\nThank you = Faleminderit'],
    ex:[['multiple_choice','Si thuhet "Mirëmëngjes"?',['Good night','Good morning','Good evening','Hello'],'Good morning',''],['multiple_choice','Çfarë do të thotë "Thank you"?',['Ju lutem','Mirupafshim','Faleminderit','Më falni'],'Faleminderit',''],['multiple_choice','Si thuhet "Natën e mirë"?',['Good afternoon','Good morning','Good evening','Good night'],'Good night',''],['fill_blank','___ morning!',['Hi','Good','Hello','Bye'],'Good',''],['fill_blank','Good ___! (natën)',['morning','evening','night','day'],'night',''],['multiple_choice','Çfarë do të thotë "Excuse me"?',['Faleminderit','Mirupafshim','Më falni','Hej'],'Më falni',''],['multiple_choice','Forma joformale e "Hello"?',['Goodbye','Hi','Good morning','Please'],'Hi',''],['fill_blank','___ you very much!',['Sorry','Please','Thank','Excuse'],'Thank','']]
  },1);

  addLesson({sq:'Prezantimi',en:'Introductions',desc:'Prezantohu dhe njoh të tjerët',emoji:'🧑',
    vocab:[['My name is...','Emri im është...','📛','My name is Besnik.','Emri im është Besnik.'],['I am...','Unë jam...','🙋','I am a student.','Unë jam student.'],["I'm from...",'Jam nga...','🌍',"I'm from Kosovo.",'Jam nga Kosova.'],['I live in...','Jetoj në...','🏠','I live in Pristina.','Jetoj në Prishtinë.'],['Nice to meet you','Gëzohem','🤝','Nice to meet you!','Gëzohem që ju takoj!'],['What is your name?','Si ju quajnë?','❓','What is your name?','Si ju quajnë?'],['How old are you?','Sa vjeç jeni?','🎂','How old are you?','Sa vjeç jeni?'],['Where are you from?','Nga jeni?','🌍','Where are you from?','Nga jeni?'],['Do you speak English?','Flisni anglisht?','🗣️','Do you speak English?','Flisni anglisht?'],['Yes','Po','✅','Yes.','Po.'],['No','Jo','❌','No.','Jo.']],
    gram:['Folja "to be"','I am / You are / He is / She is / We are / They are\n\nI am Albanian. (Unë jam shqiptar.)\nShe is a doctor. (Ajo është mjeke.)','I am = Unë jam\nYou are = Ti je'],
    ex:[['multiple_choice','Si thuhet "Emri im është..."?',["I am from...",'My name is...',"I live in...",'Nice to meet you'],'My name is...',''],['multiple_choice','Çfarë do të thotë "Nice to meet you"?',['Mirupafshim','Gëzohem që ju takoj','Sa vjeç jeni?','Nga jeni?'],'Gëzohem që ju takoj',''],['fill_blank','I ___ from Kosovo.',['am','is','are','be'],'am',''],['multiple_choice','Si pyesim "Sa vjeç jeni?"?',['Where are you from?','What is your name?','How old are you?','Do you speak English?'],'How old are you?',''],['fill_blank','My ___ is Besnik.',['name','age','from','live'],'name',''],['multiple_choice','Çfarë do të thotë "I live in Tirana"?',['Jam nga Tirana','Jetoj në Tiranë','Emri im është Tirana','Shkova'],'Jetoj në Tiranë',''],['fill_blank','She ___ a teacher.',['am','are','is','be'],'is',''],['multiple_choice','Si thuhet "Flisni anglisht?"?',['Where are you from?','Do you speak English?','How old are you?','What is your name?'],'Do you speak English?','']]
  },2);

  addLesson({sq:'Numrat 1-10',en:'Numbers 1-10',desc:'Numrat bazë',emoji:'🔢',
    vocab:[['One','Një','1️⃣','One book.','Një libër.'],['Two','Dy','2️⃣','Two cats.','Dy mace.'],['Three','Tre','3️⃣','Three birds.','Tre zogj.'],['Four','Katër','4️⃣','Four chairs.','Katër karrige.'],['Five','Pesë','5️⃣','Five fingers.','Pesë gishta.'],['Six','Gjashtë','6️⃣','Six apples.','Gjashtë mollë.'],['Seven','Shtatë','7️⃣','Seven days.','Shtatë ditë.'],['Eight','Tetë','8️⃣','Eight hours.','Tetë orë.'],['Nine','Nëntë','9️⃣','Nine students.','Nëntë studentë.'],['Ten','Dhjetë','🔟','Ten minutes.','Dhjetë minuta.']],
    gram:['Numrat 1-10','one, two, three, four, five\nsix, seven, eight, nine, ten\n\nNuk ndryshojnë sipas gjinisë.','One dog = Një qen\nTwo cats = Dy mace'],
    ex:[['multiple_choice','Çfarë do të thotë "Five"?',['Tre','Katër','Pesë','Gjashtë'],'Pesë',''],['multiple_choice','Si thuhet "Shtatë"?',['Six','Seven','Eight','Nine'],'Seven',''],['multiple_choice','Çfarë do të thotë "Ten"?',['Nëntë','Tetë','Shtatë','Dhjetë'],'Dhjetë',''],['fill_blank','I have ___ cats. (Dy)',['one','two','three','four'],'two',''],['multiple_choice','Si thuhet "Katër"?',['Three','Four','Five','Six'],'Four',''],['fill_blank','___ days in a week. (Shtatë)',['Six','Seven','Eight','Nine'],'Seven',''],['multiple_choice','Çfarë do të thotë "Eight"?',['Gjashtë','Shtatë','Tetë','Nëntë'],'Tetë',''],['multiple_choice','Si thuhet "Nëntë"?',['Seven','Eight','Nine','Ten'],'Nine','']]
  },3);

  addLesson({sq:'Ngjyrat',en:'Colors',desc:'Ngjyrat bazë',emoji:'🎨',
    vocab:[['Red','E kuqe','🔴','The apple is red.','Molla është e kuqe.'],['Blue','Blu','🔵','The sky is blue.','Qielli është blu.'],['Green','E gjelbër','🟢','The grass is green.','Bari është i gjelbër.'],['Yellow','E verdhë','🟡','The sun is yellow.','Dielli është i verdhë.'],['Black','E zezë','⚫','The cat is black.','Macja është e zezë.'],['White','E bardhë','⚪','The snow is white.','Bora është e bardhë.'],['Orange','Portokalli','🟠','The orange is orange.','Portokalli është portokalli.'],['Purple','Vjollcë','🟣','The flower is purple.','Lule është vjollcë.'],['Pink','Rozë','🩷','The dress is pink.','Fustani është rozë.'],['Brown','Kafe','🟤','The dog is brown.','Qeni është kafe.']],
    gram:['Mbiemrat e ngjyrës','Ngjyrat vendosen PARA emrit:\na RED apple\na BLUE car\n\nNuk ndryshojnë sipas gjinisë.','a blue car = makinë blu\na red apple = mollë e kuqe'],
    ex:[['multiple_choice','Çfarë do të thotë "Green"?',['E kuqe','Blu','E gjelbër','E verdhë'],'E gjelbër',''],['multiple_choice','Si thuhet "E zezë"?',['White','Gray','Brown','Black'],'Black',''],['multiple_choice','Çfarë ngjyrë është "Yellow"?',['Portokalli','E verdhë','Rozë','Vjollcë'],'E verdhë',''],['fill_blank','The sky is ___.',['red','green','blue','black'],'blue',''],['multiple_choice','Si thuhet "E bardhë"?',['Gray','Black','White','Brown'],'White',''],['fill_blank','The apple is ___.',['blue','red','green','yellow'],'red',''],['multiple_choice','Çfarë do të thotë "Purple"?',['Portokalli','Rozë','Vjollcë','Kafe'],'Vjollcë',''],['multiple_choice','Si thuhet "Portokalli"?',['Pink','Orange','Brown','Red'],'Orange','']]
  },4);

  addLesson({sq:'Familja',en:'Family',desc:'Anëtarët e familjes',emoji:'👨‍👩‍👧‍👦',
    vocab:[['Mother','Nëna','👩','My mother is kind.','Nëna ime është e mirë.'],['Father','Babai','👨','My father works.','Babai im punon.'],['Sister','Motra','👧','I have one sister.','Kam një motër.'],['Brother','Vëllai','👦','My brother is tall.','Vëllai im është i gjatë.'],['Grandmother','Gjyshja','👵','My grandmother cooks.','Gjyshja ime gatuon.'],['Grandfather','Gjyshi','👴','My grandfather is old.','Gjyshi im është i moshuar.'],['Son','Djali','👦','She has one son.','Ajo ka një djalë.'],['Daughter','Vajza','👧','He has two daughters.','Ai ka dy vajza.'],['Husband','Burri','🤵','Her husband is a doctor.','Burri i saj është mjek.'],['Wife','Gruaja','👰','His wife is a teacher.','Gruaja e tij është mësuese.']],
    gram:["Zotësia me 's","my mother's house = shtëpia e nënës\nmy father's car = makina e babait\n\nFamilia ime = My family","My mother = Nëna ime\nHis brother = Vëllai i tij"],
    ex:[['multiple_choice','Çfarë do të thotë "Mother"?',['Motra','Nëna','Gjyshja','Tezja'],'Nëna',''],['multiple_choice','Si thuhet "Vëllai"?',['Sister','Son','Brother','Uncle'],'Brother',''],['multiple_choice','Çfarë do të thotë "Grandfather"?',['Gjyshja','Babai','Gjyshi','Xhaxhai'],'Gjyshi',''],['fill_blank','I have one ___. (Motër)',['brother','sister','son','daughter'],'sister',''],['multiple_choice','Si thuhet "Vajza"?',['Wife','Sister','Daughter','Aunt'],'Daughter',''],['fill_blank','Her ___ is a doctor.',['son','uncle','husband','brother'],'husband',''],['multiple_choice','Si thuhet "Gjyshja"?',['Grandfather','Mother','Aunt','Grandmother'],'Grandmother',''],['fill_blank','My ___ is tall. (Vëllai)',['mother','sister','brother','father'],'brother','']]
  },5);

  addLesson({sq:'Kafshët',en:'Animals',desc:'Kafshë shtëpiake dhe egër',emoji:'🐾',
    vocab:[['Dog','Qeni','🐕','The dog barks.','Qeni leh.'],['Cat','Macja','🐈','The cat sleeps.','Macja fle.'],['Bird','Zogu','🐦','The bird sings.','Zogu këndon.'],['Fish','Peshku','🐟','I have a fish.','Kam një peshk.'],['Horse','Kali','🐴','The horse runs.','Kali vrapon.'],['Cow','Lopa','🐄','The cow gives milk.','Lopa jep qumësht.'],['Rabbit','Lepuri','🐰','The rabbit is white.','Lepuri është i bardhë.'],['Lion','Luani','🦁','The lion roars.','Luani rënkon.'],['Elephant','Elefanti','🐘','The elephant is big.','Elefanti është i madh.'],['Sheep','Delia','🐑','The sheep has wool.','Delia ka lesh.']],
    gram:['Shumësi i rregullt','dog → dogs\ncat → cats\nbird → birds\n\nPashme: fish → fish, sheep → sheep','one dog → two dogs\none cat → three cats'],
    ex:[['multiple_choice','Çfarë do të thotë "Dog"?',['Macja','Qeni','Zogu','Peshku'],'Qeni',''],['multiple_choice','Si thuhet "Lopa"?',['Horse','Cow','Pig','Chicken'],'Cow',''],['multiple_choice','Çfarë do të thotë "Lion"?',['Elefanti','Lepuri','Luani','Kali'],'Luani',''],['fill_blank','The ___ gives milk.',['dog','cat','cow','pig'],'cow',''],['multiple_choice','Si thuhet "Delia"?',['Pig','Sheep','Rabbit','Chicken'],'Sheep',''],['fill_blank','The ___ is white. (Lepuri)',['cat','rabbit','sheep','dog'],'rabbit',''],['multiple_choice','Çfarë do të thotë "Elephant"?',['Luani','Kali','Elefanti','Zogu'],'Elefanti',''],['multiple_choice','Si thuhet "Kali"?',['Dog','Fish','Bird','Horse'],'Horse','']]
  },6);

  addLesson({sq:'Ushqimi',en:'Food & Drinks',desc:'Ushqimet dhe pijet',emoji:'🍎',
    vocab:[['Bread','Buka','🍞','I eat bread.','Ha bukë.'],['Milk','Qumështi','🥛','Milk is healthy.','Qumështi është i shëndetshëm.'],['Egg','Veza','🥚','I eat two eggs.','Ha dy vezë.'],['Apple','Molla','🍎','The apple is red.','Molla është e kuqe.'],['Water','Uji','💧','Drink more water.','Pi më shumë ujë.'],['Coffee','Kafja','☕','I drink coffee.','Pi kafe.'],['Tea','Çaji','🍵','She drinks tea.','Ajo pi çaj.'],['Rice','Orizi','🍚','We eat rice.','Hamë oriz.'],['Pizza','Pica','🍕','I love pizza.','Dua picën.'],['Banana','Banania','🍌','Bananas are yellow.','Bananet janë të verdha.']],
    gram:["I like / I don't like","I like coffee. (Më pëlqen kafja.)\nI don't like milk. (Nuk më pëlqen.)\nDo you like pizza? (Të pëlqen pica?)","I like tea. = Më pëlqen çaji.\nI don't like coffee. = Nuk më pëlqen."],
    ex:[['multiple_choice','Çfarë do të thotë "Bread"?',['Orizi','Mishi','Buka','Veza'],'Buka',''],['multiple_choice','Si thuhet "Uji"?',['Juice','Milk','Tea','Water'],'Water',''],['multiple_choice','Çfarë do të thotë "Apple"?',['Banania','Molla','Portokalli','Dardha'],'Molla',''],['fill_blank','I drink ___ in the morning.',['tea','juice','coffee','water'],'coffee',''],['multiple_choice','Si thuhet "Qumështi"?',['Water','Juice','Milk','Tea'],'Milk',''],['fill_blank','I eat two ___.',['breads','milks','eggs','meats'],'eggs',''],['multiple_choice','Çfarë do të thotë "Rice"?',['Mishi','Buka','Veza','Orizi'],'Orizi',''],['multiple_choice','Si thuhet "Çaji"?',['Coffee','Juice','Tea','Milk'],'Tea','']]
  },7);

  addLesson({sq:'Shtëpia',en:'The Home',desc:'Dhomat dhe gjërat në shtëpi',emoji:'🏠',
    vocab:[['Kitchen','Kuzhina','🍳','She cooks in the kitchen.','Ajo gatuon.'],['Bathroom','Banja','🚿','The bathroom is upstairs.','Banja është lart.'],['Bedroom','Dhoma e gjumit','🛏️','My bedroom is clean.','Dhoma ime është e pastër.'],['Living room','Dhoma e ndenjjes','🛋️','We watch TV here.','Shohim TV këtu.'],['Door','Dera','🚪','Close the door.','Mbyll derën.'],['Window','Dritarja','🪟','Open the window.','Hap dritaren.'],['Table','Tavolina','🪑','Food is on the table.','Ushqimi është mbi tavolinë.'],['Chair','Karrigia','🪑','Sit on the chair.','Ulu.'],['Bed','Krevati','🛏️','The bed is comfortable.','Krevati është komod.'],['Sofa','Divani','🛋️','The sofa is soft.','Divani është i butë.']],
    gram:['Parafjalët e vendit','ON the table (mbi)\nIN the room (në)\nUNDER the bed (nën)\nNEXT TO the door (pranë)','The book is ON the table.\nThe cat is UNDER the chair.'],
    ex:[['multiple_choice','Çfarë do të thotë "Kitchen"?',['Banja','Dhoma e gjumit','Kuzhina','Dhoma e ndenjjes'],'Kuzhina',''],['multiple_choice','Si thuhet "Dritarja"?',['Door','Chair','Table','Window'],'Window',''],['multiple_choice','Çfarë do të thotë "Bed"?',['Divani','Karrigia','Tavolina','Krevati'],'Krevati',''],['fill_blank','Close the ___.',['window','table','door','chair'],'door',''],['multiple_choice','Si thuhet "Dhoma e gjumit"?',['Kitchen','Living room','Bathroom','Bedroom'],'Bedroom',''],['fill_blank','The food is on the ___.',['chair','sofa','bed','table'],'table',''],['multiple_choice','Çfarë do të thotë "Bathroom"?',['Kuzhina','Banja','Dhoma','Shtëpia'],'Banja',''],['multiple_choice','Si thuhet "Divani"?',['Table','Chair','Bed','Sofa'],'Sofa','']]
  },8);

  addLesson({sq:'Folje Bazë',en:'Basic Verbs',desc:'Foljet më të rëndësishme',emoji:'🏃',
    vocab:[['Eat','Ha','🍽️','I eat lunch.','Ha drekë.'],['Drink','Pi','💧','I drink water.','Pi ujë.'],['Sleep','Fle','😴','I sleep 8 hours.','Fle 8 orë.'],['Work','Punoj','💼','She works.','Ajo punon.'],['Read','Lexoj','📚','I read books.','Lexoj libra.'],['Write','Shkruaj','✍️','He writes.','Ai shkruan.'],['Speak','Flas','🗣️','I speak English.','Flas anglisht.'],['Go','Shkoj','🚶','I go to school.','Shkoj.'],['Come','Vij','🏠','Come here!','Eja këtu!'],['Listen','Dëgjoj','👂','Listen carefully.','Dëgjo me kujdes.']],
    gram:['Simple Present','I eat / You eat / He eats / She eats\nKujdes: +s me he/she/it!\n\nMohim: I do not eat = I don\'t eat\nPyetje: Do you eat?','I eat breakfast.\nShe drinks coffee.\nDo you speak English?'],
    ex:[['multiple_choice','Çfarë do të thotë "Read"?',['Shkruaj','Lexoj','Flas','Dëgjoj'],'Lexoj',''],['multiple_choice','Si thuhet "Fle"?',['Work','Walk','Sleep','Run'],'Sleep',''],['multiple_choice','Çfarë do të thotë "Speak"?',['Dëgjoj','Kuptoj','Shoh','Flas'],'Flas',''],['fill_blank','I ___ to school.',['come','run','go','walk'],'go',''],['multiple_choice','Si thuhet "Shkruaj"?',['Read','Listen','Write','Understand'],'Write',''],['fill_blank','She ___ in an office.',['eats','runs','works','sleeps'],'works',''],['multiple_choice','Çfarë do të thotë "Listen"?',['Shoh','Flas','Kuptoj','Dëgjoj'],'Dëgjoj',''],['multiple_choice','Si thuhet "Ha mëngjes"?',['I drink breakfast','I eat breakfast','I sleep','I work'],'I eat breakfast','']]
  },9);

  addLesson({sq:'Fjali të Para',en:'First Sentences',desc:'Fjali të dobishme për komunikim',emoji:'💬',
    vocab:[['I want...','Dua...','🙏','I want coffee.','Dua kafe.'],['I need...','Më duhet...','❗','I need help.','Më duhet ndihmë.'],['I like...','Më pëlqen...','❤️','I like music.','Më pëlqen muzika.'],['Can you help me?','Mund të ndihmoni?','🆘','Can you help me?','Mund të ndihmoni?'],['Where is...?','Ku ndodhet...?','❓','Where is the bathroom?','Ku është banja?'],['How much is...?','Sa kushton...?','💰','How much is this?','Sa kushton kjo?'],['I understand','Kuptoj','✅','I understand.','Kuptoj.'],["I don't understand",'Nuk kuptoj','❌',"I don't understand.",'Nuk kuptoj.'],['Can you repeat?','Mund të përsërisni?','🔄','Can you repeat?','Mund të përsërisni?'],['Slowly please','Ngadalë ju lutem','🐢','Speak slowly.','Fli ngadalë.']],
    gram:['Fraza thelbësore','Kur nuk kupton:\nI don\'t understand.\nCan you repeat?\n\nKur kërkon:\nI want... / I need...\nCan you help me?\n\nKur pyet:\nWhere is...? / How much is...?','Can you help? = Mund të ndihmoni?\nI don\'t understand. = Nuk kuptoj.'],
    ex:[['multiple_choice','Si thuhet "Dua..."?',['I need...','I like...','I want...','I have...'],'I want...',''],['multiple_choice','Çfarë do të thotë "Can you help me?"?',['Ku ndodhet?','Sa kushton?','Kuptoj','Mund të ndihmoni?'],'Mund të ndihmoni?',''],['multiple_choice','Si thuhet "Nuk kuptoj"?',["I understand","I don't like","I don't understand","I don't want"],"I don't understand",''],['fill_blank','___ is the bathroom?',['How much','Where','What','Who'],'Where',''],['multiple_choice','Çfarë do të thotë "How much is this?"?',['Ku ndodhet?','Çfarë është?','Sa kushton?','Kush është?'],'Sa kushton?',''],['fill_blank','I ___ music. (Më pëlqen)',['want','need','like','understand'],'like',''],['multiple_choice','Si thuhet "Mund të përsërisni?"?',['Can you help me?','Can you repeat?','Can you speak?','Can you go?'],'Can you repeat?',''],['multiple_choice','Çfarë do të thotë "I need help"?',['Dua ndihmë','Më duhet ndihmë','Kam ndihmë','Jap ndihmë'],'Më duhet ndihmë','']]
  },10);

  const adminHash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT OR IGNORE INTO admin_users (username, password_hash) VALUES (?, ?)').run('admin', adminHash);
  console.log('Seeded English A1');
}

seedData();

// ─── SEED GERMAN ──────────────────────────────────────────────────────────────
function seedGerman() {
  if (db.prepare("SELECT id FROM languages WHERE code='de'").get()) return;

  const lang = db.prepare('INSERT INTO languages (name,code,flag,description,sort_order) VALUES (?,?,?,?,?)').run('Gjermanisht','de','🇩🇪','Mëso gjermanisht nga shqipja',2);
  const deId = lang.lastInsertRowid;

  const deColors = {A1:'#22c55e',A2:'#3b82f6',B1:'#8b5cf6',B2:'#f59e0b',C1:'#ef4444',C2:'#ec4899'};
  const insLvl = db.prepare('INSERT INTO levels (language_id,code,name,description,color,sort_order) VALUES (?,?,?,?,?,?)');
  [
    {code:'A1',name:'Fillestar',desc:'Bazat e gjuhës gjermane',o:1},
    {code:'A2',name:'Fillestar i Avancuar',desc:'Zgjerimi i njohurive',o:2},
    {code:'B1',name:'Mesatar',desc:'Komunikim i pavarur',o:3},
    {code:'B2',name:'Mesatar i Avancuar',desc:'Rrjedhshmëri',o:4},
    {code:'C1',name:'i Avancuar',desc:'Njohuri të thella',o:5},
    {code:'C2',name:'Ekspert',desc:'Zotërim i plotë',o:6},
  ].forEach(l => insLvl.run(deId, l.code, l.name, l.desc, deColors[l.code], l.o));

  const lvls = db.prepare('SELECT * FROM levels WHERE language_id=? ORDER BY sort_order').all(deId);
  const [a1,a2,b1,b2,c1,c2] = lvls;

  const insL = db.prepare('INSERT INTO lessons (level_id,title_sq,title_en,description,emoji,sort_order,xp_reward) VALUES (?,?,?,?,?,?,?)');
  const insV = db.prepare('INSERT INTO vocabulary (lesson_id,word,translation,emoji,example,example_translation,sort_order) VALUES (?,?,?,?,?,?,?)');
  const insG = db.prepare('INSERT INTO grammar_notes (lesson_id,title,content,examples) VALUES (?,?,?,?)');
  const insE = db.prepare('INSERT INTO exercises (lesson_id,type,question,options,correct_answer,explanation,sort_order) VALUES (?,?,?,?,?,?,?)');

  const addL = (lvlId, data, order) => {
    const r = insL.run(lvlId, data.sq, data.de, data.desc, data.emoji, order, 25);
    const lid = r.lastInsertRowid;
    data.vocab.forEach((v,i) => insV.run(lid,v[0],v[1],v[2]||'📝',v[3]||'',v[4]||'',i));
    if (data.gram) insG.run(lid, data.gram[0], data.gram[1], data.gram[2]||'');
    data.ex.forEach((e,i) => insE.run(lid,e[0],e[1],JSON.stringify(e[2]),e[3],e[4]||'',i));
  };

  // ── A1 LESSONS ──
  addL(a1.id,{sq:'Përshëndetjet',de:'Begrüßungen',desc:'Si të përshëndesësh në gjermanisht',emoji:'👋',
    vocab:[['Hallo','Përshëndetje','👋','Hallo, wie geht es dir?','Përshëndetje, si jeni?'],['Guten Morgen','Mirëmëngjes','🌅','Guten Morgen!','Mirëmëngjes!'],['Guten Tag','Mirëdita','☀️','Guten Tag!','Mirëdita!'],['Guten Abend','Mirëmbrëma','🌆','Guten Abend!','Mirëmbrëma!'],['Gute Nacht','Natën e mirë','🌙','Gute Nacht!','Natën e mirë!'],['Auf Wiedersehen','Mirupafshim','🤝','Auf Wiedersehen!','Mirupafshim!'],['Tschüss','Ciao / Mirupafshim','👋','Tschüss!','Ciao!'],['Danke','Faleminderit','🙏','Danke schön!','Faleminderit shumë!'],['Bitte','Ju lutem / S\'ka përse','🤲','Bitte helfen Sie mir.','Ju lutem ndihmomë.'],['Entschuldigung','Më falni','😔','Entschuldigung!','Më falni!'],['Es tut mir leid','Më vjen keq','😞','Es tut mir leid.','Më vjen keq.'],['Wie geht es Ihnen?','Si jeni?','❓','Wie geht es Ihnen?','Si jeni?']],
    gram:['Përshëndetjet sipas kohës','Guten Morgen – Mirëmëngjes (deri 12:00)\nGuten Tag – Mirëdita (12–18h)\nGuten Abend – Mirëmbrëma (pas 18h)\nGute Nacht – Natën e mirë\nHallo – Përshëndetje (gjithmonë)\nTschüss – Mirupafshim (joformal)','Hallo = Përshëndetje\nDanke = Faleminderit\nBitte = Ju lutem'],
    ex:[['multiple_choice','Si thuhet "Mirëmëngjes" në gjermanisht?',['Guten Tag','Guten Morgen','Guten Abend','Gute Nacht'],'Guten Morgen',''],['multiple_choice','Çfarë do të thotë "Danke"?',['Ju lutem','Mirupafshim','Faleminderit','Më falni'],'Faleminderit',''],['multiple_choice','Si thuhet "Mirupafshim" (formal)?',['Tschüss','Hallo','Auf Wiedersehen','Danke'],'Auf Wiedersehen',''],['fill_blank','Guten ___ ! (Mirëdita)',['Morgen','Abend','Tag','Nacht'],'Tag',''],['multiple_choice','Çfarë do të thotë "Bitte"?',['Faleminderit','Mirupafshim','Më falni','Ju lutem'],'Ju lutem',''],['fill_blank','Gute ___ ! (Natën e mirë)',['Tag','Morgen','Nacht','Abend'],'Nacht',''],['multiple_choice','Cila është forma joformale e "Auf Wiedersehen"?',['Danke','Hallo','Tschüss','Bitte'],'Tschüss',''],['fill_blank','Guten ___ ! (Mirëmëngjes)',['Tag','Morgen','Abend','Nacht'],'Morgen','']]
  },1);

  addL(a1.id,{sq:'Prezantimi',de:'Sich vorstellen',desc:'Prezantohu në gjermanisht',emoji:'🧑',
    vocab:[['Ich heiße...','Emri im është...','📛','Ich heiße Maria.','Emri im është Maria.'],['Ich bin...','Unë jam...','🙋','Ich bin Student.','Unë jam student.'],['Ich komme aus...','Jam nga...','🌍','Ich komme aus dem Kosovo.','Jam nga Kosova.'],['Ich wohne in...','Jetoj në...','🏠','Ich wohne in Pristina.','Jetoj në Prishtinë.'],['Wie heißen Sie?','Si ju quajnë?','❓','Wie heißen Sie?','Si ju quajnë?'],['Woher kommen Sie?','Nga jeni?','🌍','Woher kommen Sie?','Nga jeni?'],['Wie alt sind Sie?','Sa vjeç jeni?','🎂','Wie alt sind Sie?','Sa vjeç jeni?'],['Ich bin ... Jahre alt','Jam ... vjeç','🎂','Ich bin zwanzig Jahre alt.','Jam njëzet vjeç.'],['Freut mich!','Gëzohem!','🤝','Freut mich, Sie kennenzulernen!','Gëzohem që ju takoj!'],['Sprechen Sie Deutsch?','Flisni gjermanisht?','🗣️','Sprechen Sie Deutsch?','Flisni gjermanisht?'],['Ja','Po','✅','Ja, ich spreche Deutsch.','Po, flas gjermanisht.'],['Nein','Jo','❌','Nein, leider nicht.','Jo, fatkeqësisht jo.']],
    gram:['Folja "sein" (jam)','ich bin = unë jam\ndu bist = ti je\ner/sie ist = ai/ajo është\nwir sind = ne jemi\nsie sind = ata janë\n\nIch bin Albaner. = Unë jam shqiptar.\nSie ist Ärztin. = Ajo është mjeke.','ich bin = unë jam\ndu bist = ti je\ner/sie ist = ai/ajo është'],
    ex:[['multiple_choice','Si thuhet "Emri im është..."?',['Ich bin...','Ich heiße...','Ich komme aus...','Ich wohne in...'],'Ich heiße...',''],['multiple_choice','Çfarë do të thotë "Freut mich"?',['Mirupafshim','Gëzohem','Sa vjeç jeni?','Nga jeni?'],'Gëzohem',''],['fill_blank','Ich ___ aus dem Kosovo.',['heiße','bin','komme','wohne'],'komme',''],['multiple_choice','Si pyesim "Si ju quajnë?"?',['Wie alt sind Sie?','Wie heißen Sie?','Woher kommen Sie?','Sprechen Sie Deutsch?'],'Wie heißen Sie?',''],['fill_blank','Ich ___ zwanzig Jahre alt.',['heiße','komme','bin','wohne'],'bin',''],['multiple_choice','Çfarë do të thotë "Sprechen Sie Deutsch?"?',['Ku jetoni?','Flisni gjermanisht?','Sa vjeç jeni?','Nga jeni?'],'Flisni gjermanisht?',''],['fill_blank','Ich wohne ___ Berlin.',['aus','in','zu','von'],'in',''],['multiple_choice','Forma e "jam" me "ich"?',['bist','ist','bin','sind'],'bin','']]
  },2);

  addL(a1.id,{sq:'Numrat 1-10',de:'Zahlen 1-10',desc:'Numrat bazë në gjermanisht',emoji:'🔢',
    vocab:[['eins','Një','1️⃣','Ich habe eins.','Kam një.'],['zwei','Dy','2️⃣','Zwei Katzen.','Dy mace.'],['drei','Tre','3️⃣','Drei Bücher.','Tre libra.'],['vier','Katër','4️⃣','Vier Stühle.','Katër karrige.'],['fünf','Pesë','5️⃣','Fünf Finger.','Pesë gishta.'],['sechs','Gjashtë','6️⃣','Sechs Äpfel.','Gjashtë mollë.'],['sieben','Shtatë','7️⃣','Sieben Tage.','Shtatë ditë.'],['acht','Tetë','8️⃣','Acht Stunden.','Tetë orë.'],['neun','Nëntë','9️⃣','Neun Studenten.','Nëntë studentë.'],['zehn','Dhjetë','🔟','Zehn Minuten.','Dhjetë minuta.']],
    gram:['Numrat 1-10 në gjermanisht','eins, zwei, drei, vier, fünf\nsechs, sieben, acht, neun, zehn\n\nKujdes: "eins" (1 i vetëm), "ein" para emrave:\nein Buch = një libër\nzwei Bücher = dy libra','eins = Një\nzwei = Dy\nzehn = Dhjetë'],
    ex:[['multiple_choice','Çfarë do të thotë "fünf"?',['Tre','Katër','Pesë','Gjashtë'],'Pesë',''],['multiple_choice','Si thuhet "Shtatë"?',['sechs','sieben','acht','neun'],'sieben',''],['multiple_choice','Çfarë do të thotë "zehn"?',['Nëntë','Tetë','Shtatë','Dhjetë'],'Dhjetë',''],['fill_blank','Ich habe ___ Katzen. (Dy)',['eins','zwei','drei','vier'],'zwei',''],['multiple_choice','Si thuhet "Katër"?',['drei','vier','fünf','sechs'],'vier',''],['fill_blank','___ Tage in der Woche. (Shtatë)',['sechs','sieben','acht','neun'],'sieben',''],['multiple_choice','Çfarë do të thotë "acht"?',['Gjashtë','Shtatë','Tetë','Nëntë'],'Tetë',''],['multiple_choice','Si thuhet "Nëntë"?',['sieben','acht','neun','zehn'],'neun','']]
  },3);

  addL(a1.id,{sq:'Ngjyrat',de:'Farben',desc:'Ngjyrat bazë në gjermanisht',emoji:'🎨',
    vocab:[['rot','E kuqe','🔴','Der Apfel ist rot.','Molla është e kuqe.'],['blau','Blu','🔵','Der Himmel ist blau.','Qielli është blu.'],['grün','E gjelbër','🟢','Das Gras ist grün.','Bari është i gjelbër.'],['gelb','E verdhë','🟡','Die Sonne ist gelb.','Dielli është i verdhë.'],['schwarz','E zezë','⚫','Die Katze ist schwarz.','Macja është e zezë.'],['weiß','E bardhë','⚪','Der Schnee ist weiß.','Bora është e bardhë.'],['orange','Portokalli','🟠','Die Orange ist orange.','Portokalli është portokalli.'],['lila','Vjollcë','🟣','Die Blume ist lila.','Lule është vjollcë.'],['rosa','Rozë','🩷','Das Kleid ist rosa.','Fustani është rozë.'],['braun','Kafe','🟤','Der Hund ist braun.','Qeni është ngjyrë kafe.']],
    gram:['Mbiemrat e ngjyrës','Ngjyrat shpesh ndryshojnë sipas gjinisë:\nder rote Apfel (mollë e kuqe)\ndie blaue Blume (lule blu)\ndas grüne Gras (bar i gjelbër)\n\nPas "ist" (është) nuk ndryshojnë:\nDer Apfel ist rot.\nDie Blume ist blau.','Der Apfel ist rot.\nDie Blume ist blau.\nDas Auto ist grün.'],
    ex:[['multiple_choice','Çfarë do të thotë "grün"?',['E kuqe','Blu','E gjelbër','E verdhë'],'E gjelbër',''],['multiple_choice','Si thuhet "E zezë"?',['weiß','grau','braun','schwarz'],'schwarz',''],['multiple_choice','Çfarë ngjyrë është "gelb"?',['Portokalli','E verdhë','Rozë','Vjollcë'],'E verdhë',''],['fill_blank','Der Himmel ist ___ .',['rot','grün','blau','schwarz'],'blau',''],['multiple_choice','Si thuhet "E bardhë"?',['grau','schwarz','weiß','braun'],'weiß',''],['fill_blank','Der Apfel ist ___ .',['blau','rot','grün','gelb'],'rot',''],['multiple_choice','Çfarë do të thotë "lila"?',['Portokalli','Rozë','Vjollcë','Kafe'],'Vjollcë',''],['multiple_choice','Si thuhet "Portokalli"?',['rosa','orange','braun','rot'],'orange','']]
  },4);

  addL(a1.id,{sq:'Familja',de:'Familie',desc:'Anëtarët e familjes në gjermanisht',emoji:'👨‍👩‍👧‍👦',
    vocab:[['die Mutter','Nëna','👩','Meine Mutter ist nett.','Nëna ime është e mirë.'],['der Vater','Babai','👨','Mein Vater arbeitet.','Babai im punon.'],['die Schwester','Motra','👧','Ich habe eine Schwester.','Kam një motër.'],['der Bruder','Vëllai','👦','Mein Bruder ist groß.','Vëllai im është i madh.'],['die Großmutter','Gjyshja','👵','Meine Großmutter kocht.','Gjyshja ime gatuon.'],['der Großvater','Gjyshi','👴','Mein Großvater ist alt.','Gjyshi im është i moshuar.'],['der Sohn','Djali','👦','Sie hat einen Sohn.','Ajo ka një djalë.'],['die Tochter','Vajza','👧','Er hat zwei Töchter.','Ai ka dy vajza.'],['der Mann','Burri','🤵','Ihr Mann ist Arzt.','Burri i saj është mjek.'],['die Frau','Gruaja / Zonja','👰','Seine Frau ist Lehrerin.','Gruaja e tij është mësuese.']],
    gram:['Gjinia (der/die/das)','Gjermanët ka tri gjini:\nder (mashkullore): der Vater, der Bruder\ndie (femërore): die Mutter, die Schwester\ndas (asnjanëse): das Kind (fëmija)\n\nMë mein/meine (im/ime):\nmein Vater (babai im)\nmeine Mutter (nëna ime)','mein Vater = babai im\nmeine Mutter = nëna ime\nmein Kind = fëmija im'],
    ex:[['multiple_choice','Çfarë do të thotë "die Mutter"?',['Motra','Nëna','Gjyshja','Tezja'],'Nëna',''],['multiple_choice','Si thuhet "Vëllai"?',['die Schwester','der Sohn','der Bruder','der Onkel'],'der Bruder',''],['multiple_choice','Çfarë do të thotë "der Großvater"?',['Gjyshja','Babai','Gjyshi','Xhaxhai'],'Gjyshi',''],['fill_blank','Ich habe eine ___ . (Motër)',['Bruder','Schwester','Sohn','Tochter'],'Schwester',''],['multiple_choice','Si thuhet "Vajza"?',['die Frau','die Schwester','die Tochter','die Tante'],'die Tochter',''],['fill_blank','Meine ___ kocht. (Gjyshja)',['Mutter','Tochter','Großmutter','Schwester'],'Großmutter',''],['multiple_choice','Gjinia e "Mutter" (nëna)?',['der','das','die','ein'],'die',''],['fill_blank','Mein ___ ist groß. (Vëllai)',['Mutter','Schwester','Bruder','Tochter'],'Bruder','']]
  },5);

  addL(a1.id,{sq:'Kafshët',de:'Tiere',desc:'Kafshë shtëpiake dhe egër',emoji:'🐾',
    vocab:[['der Hund','Qeni','🐕','Der Hund bellt.','Qeni leh.'],['die Katze','Macja','🐈','Die Katze schläft.','Macja fle.'],['der Vogel','Zogu','🐦','Der Vogel singt.','Zogu këndon.'],['der Fisch','Peshku','🐟','Ich habe einen Fisch.','Kam një peshk.'],['das Pferd','Kali','🐴','Das Pferd läuft.','Kali vrapon.'],['die Kuh','Lopa','🐄','Die Kuh gibt Milch.','Lopa jep qumësht.'],['das Kaninchen','Lepuri','🐰','Das Kaninchen ist weiß.','Lepuri është i bardhë.'],['der Löwe','Luani','🦁','Der Löwe brüllt.','Luani rënkon.'],['der Elefant','Elefanti','🐘','Der Elefant ist groß.','Elefanti është i madh.'],['das Schaf','Delia','🐑','Das Schaf hat Wolle.','Delia ka lesh.']],
    gram:['Shumësi në gjermanisht','Shumësi është i parregullt:\nder Hund → die Hunde (qentë)\ndie Katze → die Katzen (macet)\nder Vogel → die Vögel (zogjtë)\n\nNë shumës gjithmonë "die":\nder Hund (njëjës) → die Hunde (shumës)','der Hund → die Hunde\ndie Katze → die Katzen\ndas Tier → die Tiere'],
    ex:[['multiple_choice','Çfarë do të thotë "der Hund"?',['Macja','Qeni','Zogu','Peshku'],'Qeni',''],['multiple_choice','Si thuhet "Lopa"?',['das Pferd','die Kuh','das Schaf','der Hase'],'die Kuh',''],['multiple_choice','Çfarë do të thotë "der Löwe"?',['Elefanti','Lepuri','Luani','Kali'],'Luani',''],['fill_blank','Die ___ gibt Milch. (Lopa)',['Katze','Hund','Kuh','Vogel'],'Kuh',''],['multiple_choice','Si thuhet "Delia"?',['die Ziege','das Schaf','das Kaninchen','der Hahn'],'das Schaf',''],['fill_blank','Das ___ ist weiß. (Lepuri)',['Katze','Kaninchen','Schaf','Hund'],'Kaninchen',''],['multiple_choice','Gjinia e "Elefant"?',['die','das','der','ein'],'der',''],['multiple_choice','Si thuhet "Kali"?',['der Hund','der Fisch','der Vogel','das Pferd'],'das Pferd','']]
  },6);

  addL(a1.id,{sq:'Ushqimi',de:'Essen und Trinken',desc:'Ushqimet dhe pijet në gjermanisht',emoji:'🍎',
    vocab:[['das Brot','Buka','🍞','Ich esse Brot.','Ha bukë.'],['die Milch','Qumështi','🥛','Milch ist gesund.','Qumështi është i shëndetshëm.'],['das Ei','Veza','🥚','Ich esse zwei Eier.','Ha dy vezë.'],['der Apfel','Molla','🍎','Der Apfel ist rot.','Molla është e kuqe.'],['das Wasser','Uji','💧','Trink mehr Wasser.','Pi më shumë ujë.'],['der Kaffee','Kafja','☕','Ich trinke Kaffee.','Pi kafe.'],['der Tee','Çaji','🍵','Sie trinkt Tee.','Ajo pi çaj.'],['der Reis','Orizi','🍚','Wir essen Reis.','Hamë oriz.'],['die Pizza','Pica','🍕','Ich liebe Pizza.','Dua picën.'],['die Banane','Banania','🍌','Bananen sind gelb.','Bananet janë të verdha.']],
    gram:["Ich mag / Ich mag nicht","Ich mag Kaffee. (Dua kafe.)\nIch mag keine Milch. (Nuk dua qumësht.)\nMagst du Pizza? (Dëshiron picë?)\n\nTrink- = pi / Ess- = ha:\nIch esse Brot. = Ha bukë.\nIch trinke Wasser. = Pi ujë.","Ich esse Brot. = Ha bukë.\nIch trinke Wasser. = Pi ujë.\nIch mag Tee. = Dua çaj."],
    ex:[['multiple_choice','Çfarë do të thotë "das Brot"?',['Orizi','Mishi','Buka','Veza'],'Buka',''],['multiple_choice','Si thuhet "Uji"?',['Saft','Milch','Tee','Wasser'],'Wasser',''],['multiple_choice','Çfarë do të thotë "der Apfel"?',['Banania','Molla','Portokalli','Dardha'],'Molla',''],['fill_blank','Ich trinke ___ . (Kafja)',['Tee','Saft','Kaffee','Wasser'],'Kaffee',''],['multiple_choice','Si thuhet "Qumështi"?',['Wasser','Saft','Milch','Tee'],'Milch',''],['fill_blank','Ich esse zwei ___ . (Vezë)',['Brote','Milch','Eier','Äpfel'],'Eier',''],['multiple_choice','Çfarë do të thotë "der Reis"?',['Mishi','Buka','Veza','Orizi'],'Orizi',''],['multiple_choice','Si thuhet "Çaji"?',['Kaffee','Saft','Tee','Milch'],'Tee','']]
  },7);

  addL(a1.id,{sq:'Shtëpia',de:'Das Zuhause',desc:'Dhomat dhe gjërat në shtëpi',emoji:'🏠',
    vocab:[['die Küche','Kuzhina','🍳','Sie kocht in der Küche.','Ajo gatuon në kuzhinë.'],['das Badezimmer','Banja','🚿','Das Badezimmer ist oben.','Banja është lart.'],['das Schlafzimmer','Dhoma e gjumit','🛏️','Mein Schlafzimmer ist sauber.','Dhoma ime është e pastër.'],['das Wohnzimmer','Dhoma e ndenjjes','🛋️','Wir sehen fern.','Shohim TV.'],['die Tür','Dera','🚪','Schließ die Tür!','Mbyll derën!'],['das Fenster','Dritarja','🪟','Öffne das Fenster!','Hap dritaren!'],['der Tisch','Tavolina','🪑','Das Essen ist auf dem Tisch.','Ushqimi është mbi tavolinë.'],['der Stuhl','Karrigia','🪑','Sitz auf dem Stuhl.','Ulu.'],['das Bett','Krevati','🛏️','Das Bett ist bequem.','Krevati është komod.'],['das Sofa','Divani','🛋️','Das Sofa ist weich.','Divani është i butë.']],
    gram:['Parafjalët e vendit','auf dem Tisch = mbi tavolinë\nin der Küche = në kuzhinë\nunter dem Bett = nën krevat\nneben der Tür = pranë derës\n\nKujdes: der → dem, die → der pas parafjalëve!','Das Buch ist auf dem Tisch.\nDie Katze ist unter dem Stuhl.'],
    ex:[['multiple_choice','Çfarë do të thotë "die Küche"?',['Banja','Dhoma gjumit','Kuzhina','Dhoma ndenjjes'],'Kuzhina',''],['multiple_choice','Si thuhet "Dritarja"?',['die Tür','der Stuhl','der Tisch','das Fenster'],'das Fenster',''],['multiple_choice','Çfarë do të thotë "das Bett"?',['Divani','Karrigia','Tavolina','Krevati'],'Krevati',''],['fill_blank','Schließ die ___ ! (Derën)',['Fenster','Tisch','Tür','Stuhl'],'Tür',''],['multiple_choice','Si thuhet "Dhoma e gjumit"?',['die Küche','das Wohnzimmer','das Badezimmer','das Schlafzimmer'],'das Schlafzimmer',''],['fill_blank','Das Essen ist auf dem ___ .',['Stuhl','Sofa','Bett','Tisch'],'Tisch',''],['multiple_choice','Çfarë do të thotë "das Badezimmer"?',['Kuzhina','Banja','Dhoma','Shtëpia'],'Banja',''],['multiple_choice','Si thuhet "Divani"?',['der Tisch','der Stuhl','das Bett','das Sofa'],'das Sofa','']]
  },8);

  addL(a1.id,{sq:'Ditët & Muajt',de:'Tage und Monate',desc:'Ditët e javës dhe muajt',emoji:'📅',
    vocab:[['Montag','E Hënë','1️⃣','Am Montag beginnt die Schule.','Shkolla fillon të Hënën.'],['Dienstag','E Martë','2️⃣','Am Dienstag.','Të Martën.'],['Mittwoch','E Mërkurë','3️⃣','Mittwoch ist Wochenmitte.','E Mërkura.'],['Donnerstag','E Enjte','4️⃣','Am Donnerstag.','Të Enjten.'],['Freitag','E Premte','5️⃣','Am Freitag.','Të Premten.'],['Samstag','E Shtunë','6️⃣','Am Samstag.','Të Shtunën.'],['Sonntag','E Diel','7️⃣','Am Sonntag.','Të Dielën.'],['Januar','Janar','❄️','Im Januar ist es kalt.','Janari është i ftohtë.'],['Juli','Korrik','☀️','Im Juli ist es heiß.','Korriku është i nxehtë.'],['Dezember','Dhjetor','🎄','Im Dezember ist Weihnachten.','Dhjetori ka Krishtlindjet.'],['heute','sot','📆','Heute ist Montag.','Sot është e Hënë.'],['morgen','nesër','➡️','Morgen ist Dienstag.','Nesër është e Martë.']],
    gram:['Ditët dhe muajt','Ditët dhe muajt gjithmonë me SHKRONJË TË MADHE.\nPërdorim "am" para ditëve:\nam Montag = të Hënën\n\nPërdorim "im" para muajve:\nim Januar = në Janar\nim Juli = në Korrik','Am Montag = Të Hënën\nIm Januar = Në Janar\nHeute = Sot'],
    ex:[['multiple_choice','Çfarë do të thotë "Freitag"?',['E Enjte','E Premte','E Shtunë','E Diel'],'E Premte',''],['multiple_choice','Si thuhet "E Hënë"?',['Dienstag','Mittwoch','Montag','Donnerstag'],'Montag',''],['multiple_choice','Çfarë do të thotë "Dezember"?',['Nëntor','Tetor','Dhjetor','Shtator'],'Dhjetor',''],['fill_blank','Am ___ beginnt die Schule. (E Hënë)',['Freitag','Samstag','Montag','Sonntag'],'Montag',''],['multiple_choice','Si thuhet "Sot"?',['morgen','gestern','heute','jetzt'],'heute',''],['fill_blank','Im ___ ist es kalt. (Janar)',['Juli','August','Januar','Juni'],'Januar',''],['multiple_choice','Çfarë do të thotë "Sonntag"?',['E Martë','E Mërkurë','E Premte','E Diel'],'E Diel',''],['multiple_choice','Si thuhet "Nesër"?',['heute','gestern','morgen','jetzt'],'morgen','']]
  },9);

  addL(a1.id,{sq:'Folje Bazë',de:'Grundverben',desc:'Foljet bazë në gjermanisht',emoji:'🏃',
    vocab:[['essen','Ha','🍽️','Ich esse Brot.','Ha bukë.'],['trinken','Pi','💧','Ich trinke Wasser.','Pi ujë.'],['schlafen','Fle','😴','Ich schlafe acht Stunden.','Fle tetë orë.'],['arbeiten','Punoj','💼','Sie arbeitet.','Ajo punon.'],['lesen','Lexoj','📚','Ich lese Bücher.','Lexoj libra.'],['schreiben','Shkruaj','✍️','Er schreibt.','Ai shkruan.'],['sprechen','Flas','🗣️','Ich spreche Deutsch.','Flas gjermanisht.'],['gehen','Shkoj','🚶','Ich gehe zur Schule.','Shkoj.'],['kommen','Vij','🏠','Komm her!','Eja këtu!'],['hören','Dëgjoj','👂','Hör zu!','Dëgjo!']],
    gram:['Konjugimi në të tashmen','ich   → e   (ich gehe)\ndu    → st  (du gehst)\ner/sie→ t   (er geht)\nwir   → en  (wir gehen)\nsie   → en  (sie gehen)\n\nMohimi me "nicht":\nIch gehe nicht. = Nuk shkoj.\nSie arbeitet nicht. = Ajo nuk punon.','ich gehe = unë shkoj\ndu gehst = ti shkon\ner geht = ai shkon'],
    ex:[['multiple_choice','Çfarë do të thotë "lesen"?',['Shkruaj','Lexoj','Flas','Dëgjoj'],'Lexoj',''],['multiple_choice','Si thuhet "Fle"?',['arbeiten','gehen','schlafen','laufen'],'schlafen',''],['multiple_choice','Çfarë do të thotë "sprechen"?',['Dëgjoj','Kuptoj','Shoh','Flas'],'Flas',''],['fill_blank','Ich ___ zur Schule. (Shkoj)',['komme','laufe','gehe','lese'],'gehe',''],['multiple_choice','Si thuhet "Shkruaj"?',['lesen','hören','schreiben','verstehen'],'schreiben',''],['fill_blank','Sie ___ . (Ajo punon)',['schläft','liest','arbeitet','geht'],'arbeitet',''],['multiple_choice','Çfarë do të thotë "hören"?',['Shoh','Flas','Kuptoj','Dëgjoj'],'Dëgjoj',''],['fill_blank','Ich ___ Bücher. (Lexoj)',['schreibe','höre','lese','gehe'],'lese','']]
  },10);

  // ── A2 LESSONS (3 lessons) ──
  addL(a2.id,{sq:'Koha e Kaluar',de:'Vergangenheit',desc:'Si flasim për të kaluarën',emoji:'⏪',
    vocab:[['haben','Kam (ndihmëse)','🔧','Ich habe gegessen.','Kam ngrënë.'],['sein','Jam (ndihmëse)','🔧','Ich bin gegangen.','Kam shkuar.'],['gegessen','Ngrënë','🍽️','Ich habe Brot gegessen.','Kam ngrënë bukë.'],['getrunken','Pirë','💧','Er hat Wasser getrunken.','Ai ka pirë ujë.'],['gegangen','Shkuar','🚶','Ich bin zur Schule gegangen.','Kam shkuar.'],['gesehen','Parë','👁️','Wir haben einen Film gesehen.','Kemi parë film.'],['gemacht','Bërë','✅','Was hast du gemacht?','Çfarë ke bërë?'],['gesagt','Thënë','🗣️','Er hat nichts gesagt.','Ai nuk ka thënë gjë.'],['gestern','Dje','⬅️','Gestern war Montag.','Dje ishte e Hënë.'],['letzte Woche','Javën e kaluar','📅','Letzte Woche...','Javën e kaluar...']],
    gram:['Perfekt (e kaluara)','Formë: haben/sein + Partizip II\n\nhaben + Partizip: veprime\nIch habe gegessen. = Kam ngrënë.\n\nsein + Partizip: lëvizje\nIch bin gegangen. = Kam shkuar.\n\nPartizip II: ge- + folja + -(e)t ose -en','Ich habe gegessen.\nIch bin gegangen.\nEr hat gearbeitet.'],
    ex:[['multiple_choice','Si formohet e kaluara me "essen"?',['ich esse','ich aß','ich habe gegessen','ich bin gegessen'],'ich habe gegessen',''],['multiple_choice','Cila folje përdoret me "gehen" (shkoj)?',['haben','machen','sehen','sein'],'sein',''],['fill_blank','Ich ___ Brot gegessen.',['bin','habe','hat','sind'],'habe',''],['multiple_choice','Si thuhet "Dje"?',['morgen','heute','gestern','jetzt'],'gestern',''],['fill_blank','Er ___ zur Schule gegangen.',['habe','haben','ist','sind'],'ist',''],['multiple_choice','Çfarë do të thotë "Was hast du gemacht?"?',['Çfarë ke ngrënë?','Ku ke shkuar?','Çfarë ke bërë?','Si je ndjerë?'],'Çfarë ke bërë?',''],['fill_blank','Wir ___ einen Film gesehen.',['sind','bin','haben','hat'],'haben',''],['multiple_choice','Partizip II i "trinken"?',['trinkt','trank','getrunken','trinkend'],'getrunken','']]
  },1);

  addL(a2.id,{sq:'Blerjet',de:'Einkaufen',desc:'Blerjet dhe çmimet',emoji:'🛒',
    vocab:[['der Supermarkt','Supermarketi','🏪','Ich gehe in den Supermarkt.','Shkoj në supermarket.'],['kaufen','Blej','🛒','Ich kaufe Brot.','Blej bukë.'],['der Preis','Çmimi','💰','Was kostet das?','Sa kushton?'],['teuer','Shtrenjtë','💸','Das ist zu teuer.','Kjo është shumë shtrenjtë.'],['billig','Lirë','💚','Das ist billig.','Kjo është lirë.'],['die Quittung','Fatura','🧾','Kann ich die Quittung haben?','Mund ta kem faturën?'],['bezahlen','Paguaj','💳','Ich bezahle mit Karte.','Paguaj me kartë.'],['das Angebot','Oferta','🏷️','Das ist im Angebot.','Kjo është në ofertë.'],['der Rabatt','Zbritja','%','10 Prozent Rabatt.','Zbritje 10%.'],['Wie viel kostet...?','Sa kushton...?','❓','Wie viel kostet das?','Sa kushton kjo?']],
    gram:['Akuzativi (rasën kallëzore)','Pas "kaufen, haben, sehen":\nder → den: Ich kaufe den Apfel.\ndie → die: Ich kaufe die Banane.\ndas → das: Ich kaufe das Brot.\n\nShembuj:\nIch kaufe einen Apfel. (mollë)\nIch sehe den Mann. (burrin)','Ich kaufe den Apfel.\nIch kaufe die Banane.\nIch kaufe das Brot.'],
    ex:[['multiple_choice','Si thuhet "Sa kushton?"?',['Wie geht es?','Wo ist das?','Wie viel kostet das?','Was ist das?'],'Wie viel kostet das?',''],['multiple_choice','Çfarë do të thotë "teuer"?',['Lirë','Shtrenjtë','Mirë','Keq'],'Shtrenjtë',''],['fill_blank','Ich ___ mit Karte. (Paguaj)',['kaufe','gehe','bezahle','nehme'],'bezahle',''],['multiple_choice','Çfarë do të thotë "das Angebot"?',['Çmimi','Fatura','Oferta','Zbritja'],'Oferta',''],['fill_blank','Das ist zu ___ . (Shtrenjtë)',['billig','gut','teuer','schön'],'teuer',''],['multiple_choice','"der Apfel" në akuzativ?',['der Apfel','die Apfel','den Apfel','das Apfel'],'den Apfel',''],['fill_blank','Kann ich die ___ haben? (Faturën)',['Preis','Quittung','Angebot','Rabatt'],'Quittung',''],['multiple_choice','Çfarë do të thotë "billig"?',['Shtrenjtë','Lirë','Shtrenjt','Mirë'],'Lirë','']]
  },2);

  addL(a2.id,{sq:'Transporti',de:'Verkehrsmittel',desc:'Mjetet e transportit',emoji:'🚗',
    vocab:[['das Auto','Makina','🚗','Ich fahre Auto.','Drejtoj makinë.'],['der Bus','Autobusi','🚌','Ich nehme den Bus.','Marr autobusin.'],['der Zug','Treni','🚂','Der Zug ist schnell.','Treni është i shpejtë.'],['das Flugzeug','Aeroplani','✈️','Ich fliege mit dem Flugzeug.','Fluturoj me aeroplan.'],['das Fahrrad','Bicikleta','🚲','Ich fahre Fahrrad.','Ngis biçikletë.'],['die U-Bahn','Metro','🚇','Ich fahre U-Bahn.','Marr metron.'],['der Bahnhof','Stacioni','🚉','Der Bahnhof ist groß.','Stacioni është i madh.'],['das Ticket','Bileta','🎟️','Ich kaufe ein Ticket.','Blej biletë.'],['zu Fuß','Në këmbë','🚶','Ich gehe zu Fuß.','Eci në këmbë.'],['die Haltestelle','Ndalesë','🚏','Wo ist die Haltestelle?','Ku është ndalesja?']],
    gram:['Mit + Dativ (me)','Mit + dativ për transportin:\nmit dem Auto = me makinë\nmit dem Bus = me autobus\nmit dem Zug = me tren\nmit dem Fahrrad = me biçikletë\n\nNë këmbë: zu Fuß (jo "mit Fuß"!)','Ich fahre mit dem Bus.\nIch gehe zu Fuß.\nIch fliege mit dem Flugzeug.'],
    ex:[['multiple_choice','Si thuhet "me autobus"?',['mit dem Auto','mit dem Fahrrad','mit dem Bus','mit dem Zug'],'mit dem Bus',''],['multiple_choice','Çfarë do të thotë "das Flugzeug"?',['Autobusi','Treni','Aeroplani','Makina'],'Aeroplani',''],['fill_blank','Ich fahre ___ . (Me makinë)',['mit dem Bus','mit dem Zug','Auto','zu Fuß'],'Auto',''],['multiple_choice','Si thuhet "Në këmbë"?',['mit dem Fuß','zu Fuß','mit Fuß','am Fuß'],'zu Fuß',''],['fill_blank','Der ___ ist groß. (Stacioni)',['Flugzeug','Bahnhof','Bus','Ticket'],'Bahnhof',''],['multiple_choice','Si thuhet "me tren"?',['mit dem Auto','mit dem Bus','mit dem Zug','mit dem Schiff'],'mit dem Zug',''],['fill_blank','Ich kaufe ein ___ . (Biletë)',['Auto','Fahrrad','Ticket','Zug'],'Ticket',''],['multiple_choice','Çfarë do të thotë "die U-Bahn"?',['Treni','Autobusi','Metro','Taksia'],'Metro','']]
  },3);

  // ── B1 (2 lessons) ──
  addL(b1.id,{sq:'Planifikimi',de:'Pläne machen',desc:'Si të bësh dhe diskutosh plane',emoji:'📋',
    vocab:[['planen','Planifikoj','📋','Ich plane eine Reise.','Planifikoj udhëtim.'],['vorhaben','Kam ndërmend','💭','Was hast du vor?','Çfarë ke ndërmend?'],['möchten','Dua / Dëshiroj','💬','Ich möchte reisen.','Dua të udhëtoj.'],['werden','Do (e ardhmja)','🔮','Ich werde kommen.','Do të vij.'],['nächste Woche','Javën tjetër','📅','Nächste Woche fahre ich.','Javën tjetër shkoj.'],['nächsten Monat','Muajin tjetër','📆','Nächsten Monat.','Muajin tjetër.'],['vielleicht','Ndoshta','🤔','Vielleicht komme ich.','Ndoshta vij.'],['auf jeden Fall','Patjetër','✅','Ich komme auf jeden Fall.','Do të vij patjetër.'],['Ich würde gerne...','Do të doja...','💫','Ich würde gerne reisen.','Do të doja të udhëtoja.'],['die Verabredung','Takimi i planifikuar','🤝','Haben wir eine Verabredung?','Kemi takim?']],
    gram:['E ardhmja (Futur I)','Futur me "werden":\nich werde + folje\ndu wirst + folje\ner/sie wird + folje\n\nIch werde kommen. = Do të vij.\nSie wird arbeiten. = Ajo do të punojë.\n\nAlternativa me "möchten":\nIch möchte reisen. = Dua të udhëtoj.','Ich werde kommen.\nEr wird arbeiten.\nWir werden reisen.'],
    ex:[['multiple_choice','Si formohet e ardhmja?',['ich habe + folje','ich bin + folje','ich werde + folje','ich soll + folje'],'ich werde + folje',''],['multiple_choice','Çfarë do të thotë "vielleicht"?',['Patjetër','Asnjëherë','Ndoshta','Gjithmonë'],'Ndoshta',''],['fill_blank','Ich ___ nächste Woche kommen.',['habe','bin','werde','möchte'],'werde',''],['multiple_choice','Si thuhet "Do të doja"?',['Ich werde gerne','Ich würde gerne','Ich möchte gerne','Ich kann gerne'],'Ich würde gerne',''],['fill_blank','Was hast du ___? (Ndërmend)',['geplant','vor','gemacht','gesagt'],'vor',''],['multiple_choice','Çfarë do të thotë "auf jeden Fall"?',['Ndoshta','Asnjëherë','Patjetër','Herë pas here'],'Patjetër',''],['fill_blank','Sie ___ arbeiten. (E ardhmja)',['hat','ist','wird','soll'],'wird',''],['multiple_choice','Forma e "möchten" me "ich"?',['möchtet','möchte','möchten','möchtest'],'möchte','']]
  },1);

  addL(b1.id,{sq:'Shëndeti',de:'Gesundheit',desc:'Shëndeti dhe mjekësia',emoji:'🏥',
    vocab:[['der Arzt','Mjeku','👨‍⚕️','Ich gehe zum Arzt.','Shkoj te mjeku.'],['krank','Sëmurë','🤒','Ich bin krank.','Jam i sëmurë.'],['gesund','Shëndetshëm','💪','Ich bin gesund.','Jam i shëndetshëm.'],['der Schmerz','Dhimbja','😣','Ich habe Schmerzen.','Kam dhimbje.'],['das Medikament','Ilaçi','💊','Nehmen Sie das Medikament.','Merrni ilaçin.'],['das Krankenhaus','Spitali','🏥','Ich bin im Krankenhaus.','Jam në spital.'],['die Erkältung','Ftohja','🤧','Ich habe eine Erkältung.','Kam të ftohur.'],['das Fieber','Temperatura','🌡️','Ich habe Fieber.','Kam temperaturë.'],['sich fühlen','Ndihem','😔','Wie fühlen Sie sich?','Si ndjeheni?'],['die Apotheke','Farmacia','💊','Die Apotheke ist um die Ecke.','Farmacia është aty pranë.']],
    gram:['Modalfoljet: müssen, können, dürfen','müssen = duhet: Ich muss zum Arzt. (Duhet të shkoj.)\nkönnen = mund: Ich kann kommen. (Mund të vij.)\ndürfen = lejohem: Darf ich? (Lejohem?)\nnicht dürfen = nuk lejohem\n\nStruktura: Modal + folja kryesore (infinitiv) në fund:\nIch muss Medikamente nehmen.','Ich muss zum Arzt. = Duhet të shkoj.\nIch kann helfen. = Mund të ndihmoj.\nDarf ich rauchen? = Lejohem të pi duhan?'],
    ex:[['multiple_choice','Çfarë do të thotë "krank"?',['Shëndetshëm','Lodhur','Sëmurë','I lumtur'],'Sëmurë',''],['multiple_choice','Si thuhet "Duhet"?',['können','dürfen','müssen','sollen'],'müssen',''],['fill_blank','Ich ___ zum Arzt. (Duhet)',['kann','darf','muss','soll'],'muss',''],['multiple_choice','Çfarë do të thotë "das Fieber"?',['Ftohja','Dhimbja','Temperatura','Ilaçi'],'Temperatura',''],['fill_blank','Ich habe eine ___ . (Ftohja)',['Fieber','Erkältung','Schmerz','Kopfschmerz'],'Erkältung',''],['multiple_choice','Si thuhet "Mund"?',['müssen','dürfen','sollen','können'],'können',''],['fill_blank','Wie ___ Sie sich? (Ndjeheni)',['haben','sind','fühlen','gehen'],'fühlen',''],['multiple_choice','Çfarë do të thotë "die Apotheke"?',['Spitali','Klinika','Farmacia','Mjeku'],'Farmacia','']]
  },2);

  // ── B2 (2 lessons) ──
  addL(b2.id,{sq:'Mediat & Teknologjia',de:'Medien und Technologie',desc:'Mediat dixhitale dhe teknologjia',emoji:'💻',
    vocab:[['das Internet','Interneti','🌐','Ich nutze das Internet.','Përdor internetin.'],['das Smartphone','Telefoni inteligjent','📱','Mein Smartphone ist neu.','Telefoni im është i ri.'],['die App','Aplikacioni','📲','Ich lade eine App herunter.','Shkarkoj një aplikacion.'],['soziale Medien','Rrjete sociale','📱','Ich nutze soziale Medien.','Përdor rrjetet sociale.'],['posten','Postoj','📤','Ich poste Fotos.','Postoj foto.'],['herunterladen','Shkarkoj','⬇️','Ich lade Musik herunter.','Shkarkoj muzikë.'],['hochladen','Ngarkoje','⬆️','Ich lade Videos hoch.','Ngarkoj video.'],['der Akku','Bateria','🔋','Der Akku ist leer.','Bateria është e zbrazur.'],['das Passwort','Fjalëkalimi','🔑','Vergiss dein Passwort nicht.','Mos harro fjalëkalimin.'],['die Datei','Skedari','📁','Ich schicke eine Datei.','Dërgoj një skedar.']],
    gram:['Lidhëzat (Konjunktionen)','weil = sepse (folja shkoin fund)\nIch bleibe zu Hause, weil ich krank bin.\n\nobwohl = megjithëse\nIch gehe aus, obwohl es regnet.\n\ndass = se\nIch denke, dass das gut ist.\n\ndamit = që të\nIch lerne, damit ich Deutsch spreche.','Ich gehe nicht, weil ich krank bin.\nIch denke, dass es gut ist.'],
    ex:[['multiple_choice','Çfarë do të thotë "herunterladen"?',['Ngarkoje','Postoj','Shkarkoj','Dërgoj'],'Shkarkoj',''],['multiple_choice','Si thuhet "sepse" (lidhëzë)?',['obwohl','dass','damit','weil'],'weil',''],['fill_blank','Ich bleibe zu Hause, ___ ich krank bin.',['dass','obwohl','damit','weil'],'weil',''],['multiple_choice','Çfarë do të thotë "der Akku"?',['Interneti','Aplikacioni','Bateria','Fjalëkalimi'],'Bateria',''],['fill_blank','Ich denke, ___ das gut ist.',['weil','obwohl','dass','damit'],'dass',''],['multiple_choice','Si thuhet "Ngarkoj (lart)"?',['herunterladen','posten','hochladen','schicken'],'hochladen',''],['multiple_choice','Çfarë do të thotë "obwohl"?',['Sepse','Që të','Megjithëse','Se'],'Megjithëse',''],['fill_blank','Ich lerne, ___ ich Deutsch spreche.',['weil','obwohl','dass','damit'],'damit','']]
  },1);

  addL(b2.id,{sq:'Puna & Karriera',de:'Arbeit und Karriere',desc:'Bota e punës dhe karrierës',emoji:'💼',
    vocab:[['die Bewerbung','Aplikimi','📝','Ich schreibe eine Bewerbung.','Shkruaj aplikim.'],['das Vorstellungsgespräch','Intervista','🤝','Ich habe ein Vorstellungsgespräch.','Kam intervistë.'],['der Lebenslauf','CV-ja','📄','Schick deinen Lebenslauf.','Dërgo CV-në tënde.'],['das Gehalt','Rroga','💰','Das Gehalt ist gut.','Rroga është e mirë.'],['die Stelle','Vendi i punës','💼','Ich suche eine Stelle.','Kërkoj vend pune.'],['der Kollege','Kolegu','👥','Meine Kollegen sind nett.','Kolegët e mi janë të mirë.'],['die Fähigkeit','Aftësia','🌟','Das ist eine wichtige Fähigkeit.','Kjo është aftësi e rëndësishme.'],['das Unternehmen','Kompania','🏢','Das Unternehmen ist groß.','Kompania është e madhe.'],['kündigen','Jap dorëheqje','🚪','Er kündigt seinen Job.','Ai jep dorëheqje.'],['einstellen','Punësoj','✅','Sie stellen neue Leute ein.','Ata punësojnë njerëz të rinj.']],
    gram:['Pasiva (Passiv)','Aktiv: Das Unternehmen stellt ein. (Kompania punëson.)\nPasiv: Er wird eingestellt. (Ai punësohet.)\n\nFormë: werden + Partizip II\nDas Gehalt wird bezahlt. = Rroga paguhet.\nDie Stelle wird besetzt. = Vendi zëvendësohet.\n\nPasivi tregon veprimin pa subjektin.','Er wird eingestellt. = Ai punësohet.\nDas Gehalt wird bezahlt. = Rroga paguhet.'],
    ex:[['multiple_choice','Si thuhet "Rroga"?',['die Fähigkeit','das Gehalt','die Stelle','das Unternehmen'],'das Gehalt',''],['multiple_choice','Çfarë do të thotë "kündigen"?',['Punësoj','Promovoj','Jap dorëheqje','Aplikoj'],'Jap dorëheqje',''],['fill_blank','Ich schreibe eine ___ . (Aplikim)',['Lebenslauf','Bewerbung','Stelle','Fähigkeit'],'Bewerbung',''],['multiple_choice','Si formohet pasivi?',['haben + Partizip II','sein + Partizip II','werden + Partizip II','können + Partizip II'],'werden + Partizip II',''],['fill_blank','Er wird ___ . (Punësohet)',['arbeitet','eingestellt','kündigt','bewirbt'],'eingestellt',''],['multiple_choice','Çfarë do të thotë "der Lebenslauf"?',['Aplikimi','Intervista','CV-ja','Kompania'],'CV-ja',''],['fill_blank','Das Gehalt wird ___ . (Paguhet)',['verdient','bezahlt','eingestellt','gekündigt'],'bezahlt',''],['multiple_choice','Si thuhet "Kolegu"?',['der Chef','die Stelle','der Kollege','das Unternehmen'],'der Kollege','']]
  },2);

  // ── C1 (2 lessons) ──
  addL(c1.id,{sq:'Argumentimi',de:'Argumentieren',desc:'Si të argumentosh dhe debatosh',emoji:'🎭',
    vocab:[['behaupten','Pohoj','💬','Ich behaupte, dass...','Pohoj se...'],['widersprechen','Kundërshtoj','🙅','Ich widerspreche dem.','Kundërshtoj këtë.'],['zustimmen','Pajtohem','✅','Ich stimme zu.','Pajtohem.'],['der Standpunkt','Pikëpamja','🎯','Mein Standpunkt ist...','Pikëpamja ime është...'],['das Argument','Argumenti','📢','Das ist ein starkes Argument.','Ky është argument i fortë.'],['einerseits','Nga njëra anë','⚖️','Einerseits...','Nga njëra anë...'],['andererseits','Nga ana tjetër','⚖️','Andererseits...','Nga ana tjetër...'],['meiner Meinung nach','Sipas mendimit tim','💭','Meiner Meinung nach...','Sipas mendimit tim...'],['im Gegensatz dazu','Ndryshe nga kjo','🔄','Im Gegensatz dazu...','Ndryshe nga kjo...'],['letztendlich','Fundja-fundja','🏁','Letztendlich...','Fundja-fundja...']],
    gram:['Konjunktiv II (hipotetikja)','Konjunktiv II shpreh hipoteza, dëshira, kushte:\nwürde + folje: Ich würde gehen. (Do të shkoja.)\n\nForma speciale:\nwären = ishin\nwäre = ishte\nhätten = kishin\nhätte = kishte\n\nIch wäre froh. = Do të isha i lumtur.\nWenn ich reich wäre, würde ich reisen.','Wenn ich Zeit hätte, würde ich lesen.\nIch würde gerne kommen.\nDas wäre schön.'],
    ex:[['multiple_choice','Çfarë do të thotë "widersprechen"?',['Pajtohem','Pohoj','Kundërshtoj','Argumentoj'],'Kundërshtoj',''],['multiple_choice','Si thuhet "Sipas mendimit tim"?',['einerseits','andererseits','meiner Meinung nach','letztendlich'],'meiner Meinung nach',''],['fill_blank','Wenn ich Zeit ___ , würde ich lesen.',['habe','hat','hätte','hatte'],'hätte',''],['multiple_choice','Çfarë shpreh Konjunktiv II?',['Veprimi i kryer','Urdhërin','Hipotezat','E ardhmja'],'Hipotezat',''],['fill_blank','Ich ___ gerne kommen.',['wäre','würde','hätte','könnte'],'würde',''],['multiple_choice','Çfarë do të thotë "einerseits"?',['Nga ana tjetër','Fundja-fundja','Nga njëra anë','Ndryshe'],'Nga njëra anë',''],['fill_blank','Das ___ schön.',['würde','wäre','hätte','könnte'],'wäre',''],['multiple_choice','Si thuhet "Pajtohem"?',['widersprechen','behaupten','zustimmen','argumentieren'],'zustimmen','']]
  },1);

  addL(c1.id,{sq:'Letërsia & Kultura',de:'Literatur und Kultur',desc:'Letërsia dhe kultura gjermane',emoji:'📖',
    vocab:[['die Literatur','Letërsia','📚','Deutsche Literatur ist reich.','Letërsia gjermane është e pasur.'],['das Werk','Vepra','🎨','Goethes Werke.','Veprat e Goethes.'],['der Autor','Autori','✍️','Der Autor ist berühmt.','Autori është i famshëm.'],['das Gedicht','Poezia','📜','Ein schönes Gedicht.','Një poezi e bukur.'],['der Roman','Romani','📕','Ich lese einen Roman.','Lexoj një roman.'],['die Epoche','Epoka','🕰️','Die Epoche der Romantik.','Epoka e romantizmit.'],['beschreiben','Përshkruaj','🖊️','Beschreibe das Werk.','Përshkruaj veprën.'],['interpretieren','Interpretoj','🔍','Wie interpretierst du das?','Si e interpreton?'],['der Stil','Stili','🎨','Der Stil ist einzigartig.','Stili është unikal.'],['die Metapher','Metafora','💫','Eine schöne Metapher.','Një metaforë e bukur.']],
    gram:['Lidhëzat subordinuese (avancuara)','während = ndërsa (koha)\nIch lese, während er schreibt.\n\nsobald = sapo\nSobald ich Zeit habe, lese ich.\n\nnachdem = pasi\nNachdem er geschrieben hatte, las er.\n\nseit = që kur / prej\nSeit ich Deutsch lerne, lese ich Bücher.','Nachdem er geschrieben hatte, las er.\nSeit ich lerne, habe ich Fortschritte.'],
    ex:[['multiple_choice','Çfarë do të thotë "das Werk"?',['Autori','Vepra','Stili','Metafora'],'Vepra',''],['multiple_choice','Si thuhet "ndërsa"?',['sobald','nachdem','seit','während'],'während',''],['fill_blank','___ ich Zeit habe, lese ich. (Sapo)',['während','sobald','nachdem','seit'],'sobald',''],['multiple_choice','Çfarë do të thotë "interpretieren"?',['Përshkruaj','Lexoj','Interpretoj','Shkruaj'],'Interpretoj',''],['fill_blank','___ er geschrieben hatte, las er. (Pasi)',['während','sobald','nachdem','seit'],'nachdem',''],['multiple_choice','Si thuhet "Romani"?',['das Gedicht','das Werk','der Roman','die Epoche'],'der Roman',''],['fill_blank','___ ich Deutsch lerne, lese ich Bücher. (Prej)',['während','sobald','nachdem','seit'],'seit',''],['multiple_choice','Çfarë do të thotë "die Metapher"?',['Metafora','Stili','Ritmi','Rimë'],'Metafora','']]
  },2);

  // ── C2 (2 lessons) ──
  addL(c2.id,{sq:'Nuancat e Gjuhës',de:'Sprachliche Nuancen',desc:'Nuancat dhe hollësitë gjuhësore',emoji:'💎',
    vocab:[['nuancieren','Nuancoj','🎨','Ich nuanciere meine Aussage.','Nuancoj deklaratën time.'],['die Konnotation','Konotacioni','💭','Das Wort hat negative Konnotationen.','Fjala ka konotacione negative.'],['implizieren','Nënkuptoj','🔍','Was impliziert das?','Çfarë nënkupton kjo?'],['der Subtext','Nënteksti','📝','Es gibt einen Subtext.','Ka nëntekst.'],['mehrdeutig','Shumëkuptimor','🌀','Das ist mehrdeutig.','Kjo është shumëkuptimore.'],['pointiert','Pikant / Preciz','🎯','Eine pointierte Aussage.','Deklaratë pikante.'],['eloquent','Elokuent','🗣️','Er spricht eloquent.','Ai flet me elokuencë.'],['subtil','Subtil','🌿','Eine subtile Bedeutung.','Kuptim subtil.'],['die Ironie','Ironia','😏','Das ist Ironie.','Kjo është ironi.'],['die Rhetorik','Retorika','📢','Die Kunst der Rhetorik.','Arti i retorikës.']],
    gram:['Stili i lartë (Gehobensprache)','Gjuha e ngritur përdor:\n1. Konjunktiv I (citat indirekt)\nEr sagt, er sei krank. = Ai thotë se është i sëmurë.\n\n2. Passivkonstruktionen komplekse\nDas soll beachtet werden.\n\n3. Inversioni stilistik\nKaum hatte er gesprochen, als... (Sapo kishte folur, kur...)\n\n4. Participkonstruktionen\nDas Buch in der Hand haltend, las er.','Er sagt, er sei müde. (Konjunktiv I)\nDas soll berücksichtigt werden.\nKaum hatte er gesprochen, als sie ankam.'],
    ex:[['multiple_choice','Çfarë do të thotë "mehrdeutig"?',['Qartë','Shumëkuptimor','I thjeshtë','I saktë'],'Shumëkuptimor',''],['multiple_choice','Konjunktiv I përdoret për?',['Hipoteza','Urdhëra','Citim indirekt','E ardhmja'],'Citim indirekt',''],['fill_blank','Er sagt, er ___ krank. (Konjunktiv I)',['ist','war','sei','wäre'],'sei',''],['multiple_choice','Çfarë do të thotë "die Ironie"?',['Metafora','Ironia','Ritmi','Rimë'],'Ironia',''],['fill_blank','Das ___ berücksichtigt werden.',['kann','soll','wird','hat'],'soll',''],['multiple_choice','Si thuhet "Elokuent"?',['subtil','pointiert','eloquent','mehrdeutig'],'eloquent',''],['multiple_choice','Çfarë do të thotë "implizieren"?',['Pohoj','Nënkuptoj','Kundërshtoj','Sqaroj'],'Nënkuptoj',''],['fill_blank','___ hatte er gesprochen, als sie ankam.',['Kaum','Sobald','Während','Nachdem'],'Kaum','']]
  },1);

  addL(c2.id,{sq:'Diskursi Akademik',de:'Akademischer Diskurs',desc:'Gjuha akademike dhe shkencore',emoji:'🎓',
    vocab:[['die These','Teza','📜','Meine These ist...','Teza ime është...'],['belegen','Dokumentoj','📋','Ich belege meine Aussage.','Dokumentoj pohimin tim.'],['widerlegen','Rrëzoj','🚫','Ich widerlege die These.','Rrëzoj tezën.'],['die Schlussfolgerung','Konkluzion','🏁','Die Schlussfolgerung ist...','Konkluzionet janë...'],['das Zitat','Citati','❝','Ich verwende ein Zitat.','Përdor një citat.'],['analysieren','Analizoj','🔬','Ich analysiere den Text.','Analizoj tekstin.'],['synthetisieren','Sintetizoj','🔗','Ich synthetisiere Informationen.','Sintetizoj informacione.'],['die Hypothese','Hipoteza','🔭','Ich stelle eine Hypothese auf.','Ngre një hipotezë.'],['empirisch','Empirik','📊','Empirische Daten.','Të dhëna empirike.'],['die Methodik','Metodologjia','📐','Die Methodik ist klar.','Metodologjia është e qartë.']],
    gram:['Gjuha akademike','Tipare:\n1. Pasivi gjeresisht: "Es wurde festgestellt, dass..." (U konstatua se...)\n2. Abstraktim: nomina vend foljesh\n "die Analyse" (analiza) jo "analysieren"\n3. Hedging (zbutje):\n "Es scheint, dass..." (Duket se...)\n "Möglicherweise..." (Ndoshta...)\n4. Gerundi (Partizip I):\n "Das analysierende Team..." (Ekipi analizues...)','Es wurde festgestellt, dass...\nDie Untersuchung zeigt, dass...\nEs scheint, als ob...'],
    ex:[['multiple_choice','Çfarë do të thotë "widerlegen"?',['Dokumentoj','Analizoj','Rrëzoj','Pohoj'],'Rrëzoj',''],['multiple_choice','Si thuhet "Hipoteza"?',['die These','das Zitat','die Hypothese','die Methodik'],'die Hypothese',''],['fill_blank','Es ___ festgestellt, dass... (U konstatua)',['hat','ist','wurde','sein'],'wurde',''],['multiple_choice','Çfarë do të thotë "empirisch"?',['Teorik','Empirik','Abstraktit','Analitik'],'Empirik',''],['fill_blank','Ich ___ die These. (Rrëzoj)',['belege','analysiere','widerlege','synthetisiere'],'widerlege',''],['multiple_choice','Hedging (zbutje) në gjuhën akademike?',['Es ist sicher...','Es wurde bewiesen...','Es scheint, dass...','Es ist offensichtlich...'],'Es scheint, dass...',''],['fill_blank','Die ___ ist klar. (Metodologjia)',['These','Hypothese','Methodik','Analyse'],'Methodik',''],['multiple_choice','Çfarë do të thotë "synthetisieren"?',['Analizoj','Rrëzoj','Dokumentoj','Sintetizoj'],'Sintetizoj','']]
  },2);

  console.log('Seeded German A1-C2');
}

seedGerman();

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Invalid token' }); }
}
function adminMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    const d = jwt.verify(token, JWT_SECRET);
    if (d.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    req.user = d; next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// ─── AUTH ─────────────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Të gjitha fushat janë të detyrueshme' });
  if (password.length < 6) return res.status(400).json({ error: 'Fjalëkalimi duhet të ketë të paktën 6 karaktere' });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const r = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(name, email, hash);
    db.prepare('INSERT INTO user_stats (user_id) VALUES (?)').run(r.lastInsertRowid);
    const token = jwt.sign({ id: r.lastInsertRowid, name, email, role: 'user' }, JWT_SECRET, { expiresIn: '30d' });
    // Telegram notification
    tgSend(`Regjistrim i ri\n<b>${name}</b> (${email})\ngjuha.gezimm.com`).catch(() => {});
    res.json({ token, user: { id: r.lastInsertRowid, name, email, role: 'user', paid: 0 } });
  } catch (e) {
    if (e.message?.includes('UNIQUE')) return res.status(400).json({ error: 'Ky email është i regjistruar tashmë' });
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Email ose fjalëkalim i gabuar' });
  db.prepare("UPDATE user_stats SET last_active=CURRENT_TIMESTAMP WHERE user_id=?").run(user.id);
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role, paid: user.paid } });
});

app.post('/api/auth/admin-login', (req, res) => {
  const { username, password } = req.body;
  const admin = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash))
    return res.status(401).json({ error: 'Kredencialet e gabuara' });
  const token = jwt.sign({ id: admin.id, username, role: 'admin' }, JWT_SECRET, { expiresIn: '8h' });
  res.json({ token });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, name, email, role, avatar, paid, created_at FROM users WHERE id = ?').get(req.user.id);
  const stats = db.prepare('SELECT * FROM user_stats WHERE user_id = ?').get(req.user.id);
  db.prepare("UPDATE user_stats SET last_active=CURRENT_TIMESTAMP WHERE user_id=?").run(req.user.id);
  res.json({ ...user, stats });
});

// ─── LANGUAGES / LEVELS / LESSONS ─────────────────────────────────────────────
app.get('/api/languages', (req, res) => {
  res.json(db.prepare('SELECT * FROM languages WHERE active = 1 ORDER BY sort_order').all());
});
app.get('/api/languages/:id/levels', (req, res) => {
  res.json(db.prepare('SELECT * FROM levels WHERE language_id = ? ORDER BY sort_order').all(req.params.id));
});
app.get('/api/levels/:id/lessons', (req, res) => {
  res.json(db.prepare('SELECT * FROM lessons WHERE level_id = ? ORDER BY sort_order').all(req.params.id));
});
app.get('/api/lessons/:id', (req, res) => {
  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(req.params.id);
  if (!lesson) return res.status(404).json({ error: 'Mësimi nuk u gjet' });
  const vocab = db.prepare('SELECT * FROM vocabulary WHERE lesson_id = ? ORDER BY sort_order').all(req.params.id);
  const grammar = db.prepare('SELECT * FROM grammar_notes WHERE lesson_id = ?').all(req.params.id);
  const exercises = db.prepare('SELECT * FROM exercises WHERE lesson_id = ? ORDER BY sort_order').all(req.params.id);
  exercises.forEach(e => { try { e.options = JSON.parse(e.options); } catch { e.options = []; } });
  res.json({ ...lesson, vocab, grammar, exercises });
});

// ─── PROGRESS ─────────────────────────────────────────────────────────────────
app.post('/api/progress/complete', authMiddleware, (req, res) => {
  const { lesson_id, score, xp_earned } = req.body;
  const uid = req.user.id;
  const existing = db.prepare('SELECT * FROM user_progress WHERE user_id=? AND lesson_id=?').get(uid, lesson_id);
  if (existing) {
    db.prepare('UPDATE user_progress SET completed=1,score=MAX(score,?),xp_earned=MAX(xp_earned,?),attempts=attempts+1,completed_at=CURRENT_TIMESTAMP WHERE user_id=? AND lesson_id=?').run(score, xp_earned, uid, lesson_id);
    if (!existing.completed) db.prepare('UPDATE user_stats SET total_xp=total_xp+?,lessons_completed=lessons_completed+1,last_activity=date("now"),last_active=CURRENT_TIMESTAMP WHERE user_id=?').run(xp_earned, uid);
  } else {
    db.prepare('INSERT INTO user_progress (user_id,lesson_id,completed,score,xp_earned,attempts,completed_at) VALUES (?,?,1,?,?,1,CURRENT_TIMESTAMP)').run(uid, lesson_id, score, xp_earned);
    db.prepare('UPDATE user_stats SET total_xp=total_xp+?,lessons_completed=lessons_completed+1,last_activity=date("now"),last_active=CURRENT_TIMESTAMP WHERE user_id=?').run(xp_earned, uid);
  }
  res.json({ success: true, stats: db.prepare('SELECT * FROM user_stats WHERE user_id=?').get(uid) });
});
app.get('/api/progress/user', authMiddleware, (req, res) => {
  res.json({
    progress: db.prepare('SELECT * FROM user_progress WHERE user_id=?').all(req.user.id),
    stats: db.prepare('SELECT * FROM user_stats WHERE user_id=?').get(req.user.id)
  });
});

// ─── PAYMENTS ─────────────────────────────────────────────────────────────────
app.post('/api/payments/request', authMiddleware, async (req, res) => {
  const { method = 'cash' } = req.body;
  const uid = req.user.id;
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
  const existing = db.prepare("SELECT * FROM payments WHERE user_id=? AND status='pending'").get(uid);
  if (existing) return res.status(400).json({ error: 'Keni një kërkesë në pritje' });
  if (user.paid) return res.status(400).json({ error: 'Tashmë jeni anëtar premium' });

  const r = db.prepare('INSERT INTO payments (user_id, method) VALUES (?, ?)').run(uid, method);
  const payId = r.lastInsertRowid;

  const msg = await tgSend(
    `Kërkesë pagese\n<b>${user.name}</b> (${user.email})\nMetoda: ${method.toUpperCase()}\nSuma: €5.00\nID pagese: #${payId}`,
    { reply_markup: JSON.stringify({ inline_keyboard: [[
      { text: '✅ Konfirmo', callback_data: `pay_ok_${payId}` },
      { text: '❌ Refuzo', callback_data: `pay_no_${payId}` }
    ]] }) }
  );
  if (msg?.result?.message_id) {
    db.prepare('UPDATE payments SET telegram_message_id=? WHERE id=?').run(msg.result.message_id, payId);
  }
  res.json({ success: true, payment_id: payId });
});

app.get('/api/payments/status', authMiddleware, (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 1').get(req.user.id);
  const user = db.prepare('SELECT paid FROM users WHERE id=?').get(req.user.id);
  res.json({ paid: !!user.paid, payment: p || null });
});

// Telegram webhook
app.post('/api/telegram/webhook', express.json(), async (req, res) => {
  res.json({ ok: true });
  const cb = req.body?.callback_query;
  if (!cb) return;
  const data = cb.data || '';
  if (data.startsWith('pay_ok_') || data.startsWith('pay_no_')) {
    const ok = data.startsWith('pay_ok_');
    const payId = parseInt(data.replace('pay_ok_','').replace('pay_no_',''));
    const payment = db.prepare('SELECT * FROM payments WHERE id=?').get(payId);
    if (!payment) return;
    if (ok) {
      db.prepare("UPDATE payments SET status='confirmed' WHERE id=?").run(payId);
      db.prepare('UPDATE users SET paid=1 WHERE id=?').run(payment.user_id);
    } else {
      db.prepare("UPDATE payments SET status='rejected' WHERE id=?").run(payId);
    }
    const user = db.prepare('SELECT name FROM users WHERE id=?').get(payment.user_id);
    const answerUrl = `/bot${TG_TOKEN}/answerCallbackQuery`;
    https.request({ hostname:'api.telegram.org', path:answerUrl, method:'POST',
      headers:{'Content-Type':'application/json'}
    }, () => {}).end(JSON.stringify({ callback_query_id: cb.id, text: ok ? `✅ Konfirmuar për ${user?.name}` : `❌ Refuzuar` }));
  }
});

// ─── TRACK INSTALL ────────────────────────────────────────────────────────────
app.post('/api/track/install', authMiddleware, (req, res) => {
  const { platform = 'android' } = req.body;
  db.prepare('INSERT INTO app_installs (user_id, platform) VALUES (?, ?)').run(req.user.id, platform);
  res.json({ ok: true });
});

// ─── ADMIN ────────────────────────────────────────────────────────────────────
app.get('/api/admin/stats', adminMiddleware, (req, res) => {
  const users = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const paid = db.prepare('SELECT COUNT(*) as c FROM users WHERE paid=1').get().c;
  const lessons = db.prepare('SELECT COUNT(*) as c FROM lessons').get().c;
  const completions = db.prepare('SELECT COUNT(*) as c FROM user_progress WHERE completed=1').get().c;
  const langs = db.prepare('SELECT COUNT(*) as c FROM languages').get().c;
  const active7 = db.prepare("SELECT COUNT(*) as c FROM user_stats WHERE last_active >= datetime('now','-7 days')").get().c;
  const active30 = db.prepare("SELECT COUNT(*) as c FROM user_stats WHERE last_active >= datetime('now','-30 days')").get().c;
  const installs = db.prepare('SELECT COUNT(*) as c FROM app_installs').get().c;
  const pendingPay = db.prepare("SELECT COUNT(*) as c FROM payments WHERE status='pending'").get().c;
  const recentReg = db.prepare("SELECT COUNT(*) as c FROM users WHERE created_at >= datetime('now','-7 days')").get().c;
  res.json({ users, paid, lessons, completions, langs, active7, active30, installs, pendingPay, recentReg });
});

app.get('/api/admin/users', adminMiddleware, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.name, u.email, u.paid, u.created_at,
      s.total_xp, s.lessons_completed, s.last_active,
      (SELECT l.code FROM user_progress up
       JOIN lessons ls ON ls.id=up.lesson_id
       JOIN levels l ON l.id=ls.level_id
       WHERE up.user_id=u.id AND up.completed=1
       ORDER BY l.sort_order DESC LIMIT 1) as top_level,
      (SELECT la.name FROM user_progress up
       JOIN lessons ls ON ls.id=up.lesson_id
       JOIN levels lv ON lv.id=ls.level_id
       JOIN languages la ON la.id=lv.language_id
       WHERE up.user_id=u.id AND up.completed=1
       ORDER BY up.completed_at DESC LIMIT 1) as active_lang
    FROM users u LEFT JOIN user_stats s ON s.user_id=u.id
    ORDER BY u.created_at DESC`).all();
  res.json(users);
});

app.get('/api/admin/payments', adminMiddleware, (req, res) => {
  const pays = db.prepare(`SELECT p.*, u.name, u.email FROM payments p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 50`).all();
  res.json(pays);
});

app.post('/api/admin/payments/:id/confirm', adminMiddleware, (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Nuk u gjet' });
  db.prepare("UPDATE payments SET status='confirmed' WHERE id=?").run(p.id);
  db.prepare('UPDATE users SET paid=1 WHERE id=?').run(p.user_id);
  res.json({ ok: true });
});

app.post('/api/admin/payments/:id/reject', adminMiddleware, (req, res) => {
  db.prepare("UPDATE payments SET status='rejected' WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

// admin languages/levels/lessons/vocab/exercises (same as before)
app.get('/api/admin/languages', adminMiddleware, (req, res) => res.json(db.prepare('SELECT * FROM languages ORDER BY sort_order').all()));
app.post('/api/admin/languages', adminMiddleware, (req, res) => {
  const { name, code, flag, description } = req.body;
  const r = db.prepare('INSERT INTO languages (name,code,flag,description) VALUES (?,?,?,?)').run(name,code,flag,description);
  const ins = db.prepare('INSERT INTO levels (language_id,code,name,description,color,sort_order) VALUES (?,?,?,?,?,?)');
  [['A1','Fillestar','Bazat','#22c55e',1],['A2','Fillestar i Avancuar','Zgjerimi','#3b82f6',2],['B1','Mesatar','Komunikim','#8b5cf6',3],['B2','Mesatar i Avancuar','Rrjedhshmëri','#f59e0b',4],['C1','i Avancuar','Njohuri','#ef4444',5],['C2','Ekspert','Zotërim','#ec4899',6]].forEach(l => ins.run(r.lastInsertRowid,...l));
  res.json({ id: r.lastInsertRowid });
});
app.get('/api/admin/levels/:langId', adminMiddleware, (req, res) => res.json(db.prepare('SELECT * FROM levels WHERE language_id=? ORDER BY sort_order').all(req.params.langId)));
app.get('/api/admin/lessons/:levelId', adminMiddleware, (req, res) => res.json(db.prepare('SELECT * FROM lessons WHERE level_id=? ORDER BY sort_order').all(req.params.levelId)));
app.post('/api/admin/lessons', adminMiddleware, (req, res) => {
  const { level_id, title_sq, title_en, description, emoji, xp_reward } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM lessons WHERE level_id=?').get(level_id).m||0;
  const r = db.prepare('INSERT INTO lessons (level_id,title_sq,title_en,description,emoji,sort_order,xp_reward) VALUES (?,?,?,?,?,?,?)').run(level_id,title_sq,title_en,description,emoji||'📚',maxOrder+1,xp_reward||25);
  res.json({ id: r.lastInsertRowid });
});
app.delete('/api/admin/lessons/:id', adminMiddleware, (req, res) => {
  ['exercises','vocabulary','grammar_notes'].forEach(t => db.prepare(`DELETE FROM ${t} WHERE lesson_id=?`).run(req.params.id));
  db.prepare('DELETE FROM lessons WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
app.get('/api/admin/vocabulary/:lessonId', adminMiddleware, (req, res) => res.json(db.prepare('SELECT * FROM vocabulary WHERE lesson_id=? ORDER BY sort_order').all(req.params.lessonId)));
app.post('/api/admin/vocabulary', adminMiddleware, (req, res) => {
  const { lesson_id, word, translation, emoji, example, example_translation } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM vocabulary WHERE lesson_id=?').get(lesson_id).m||0;
  const r = db.prepare('INSERT INTO vocabulary (lesson_id,word,translation,emoji,example,example_translation,sort_order) VALUES (?,?,?,?,?,?,?)').run(lesson_id,word,translation,emoji||'📝',example||'',example_translation||'',maxOrder+1);
  res.json({ id: r.lastInsertRowid });
});
app.delete('/api/admin/vocabulary/:id', adminMiddleware, (req, res) => { db.prepare('DELETE FROM vocabulary WHERE id=?').run(req.params.id); res.json({ ok: true }); });
app.get('/api/admin/exercises/:lessonId', adminMiddleware, (req, res) => {
  const exs = db.prepare('SELECT * FROM exercises WHERE lesson_id=? ORDER BY sort_order').all(req.params.lessonId);
  exs.forEach(e => { try { e.options = JSON.parse(e.options); } catch { e.options = []; } });
  res.json(exs);
});
app.post('/api/admin/exercises', adminMiddleware, (req, res) => {
  const { lesson_id, type, question, options, correct_answer, explanation } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM exercises WHERE lesson_id=?').get(lesson_id).m||0;
  const r = db.prepare('INSERT INTO exercises (lesson_id,type,question,options,correct_answer,explanation,sort_order) VALUES (?,?,?,?,?,?,?)').run(lesson_id,type,question,JSON.stringify(options||[]),correct_answer,explanation||'',maxOrder+1);
  res.json({ id: r.lastInsertRowid });
});
app.delete('/api/admin/exercises/:id', adminMiddleware, (req, res) => { db.prepare('DELETE FROM exercises WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ─── TTS ──────────────────────────────────────────────────────────────────────
app.get('/api/tts', (req, res) => {
  const text = (req.query.text || '').trim().slice(0, 300);
  const voice = req.query.voice || 'en-US-JennyNeural';
  if (!text) return res.status(400).json({ error: 'no text' });
  const hash = crypto.createHash('md5').update(voice + ':' + text).digest('hex');
  const filePath = path.join(ttsDir, hash + '.mp3');
  const serve = () => { res.setHeader('Content-Type','audio/mpeg'); res.setHeader('Cache-Control','public,max-age=86400'); fs.createReadStream(filePath).pipe(res); };
  if (fs.existsSync(filePath)) return serve();
  execFile('/usr/local/bin/edge-tts', ['--voice', voice, '--text', text, '--write-media', filePath], { timeout: 10000 }, (err) => {
    if (err) { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); return res.status(500).json({ error: 'tts failed' }); }
    serve();
  });
});

// Set Telegram webhook
function setWebhook() {
  const url = 'https://gjuha.gezimm.com/api/telegram/webhook';
  https.get(`https://api.telegram.org/bot${TG_TOKEN}/setWebhook?url=${encodeURIComponent(url)}`, () => {}).on('error', () => {});
}
setTimeout(setWebhook, 3000);

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`Gjuha running on port ${PORT}`));
