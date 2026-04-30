const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'gjuha-jwt-secret-2025-xK9mP2';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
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
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS languages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    code TEXT UNIQUE NOT NULL,
    flag TEXT NOT NULL,
    description TEXT,
    active INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS levels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    language_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    color TEXT DEFAULT '#22c55e',
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (language_id) REFERENCES languages(id)
  );
  CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level_id INTEGER NOT NULL,
    title_sq TEXT NOT NULL,
    title_en TEXT NOT NULL,
    description TEXT,
    emoji TEXT DEFAULT '📚',
    sort_order INTEGER DEFAULT 0,
    xp_reward INTEGER DEFAULT 25,
    FOREIGN KEY (level_id) REFERENCES levels(id)
  );
  CREATE TABLE IF NOT EXISTS vocabulary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL,
    word TEXT NOT NULL,
    translation TEXT NOT NULL,
    pronunciation TEXT,
    emoji TEXT DEFAULT '📝',
    example TEXT,
    example_translation TEXT,
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS grammar_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    examples TEXT,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    question TEXT NOT NULL,
    options TEXT,
    correct_answer TEXT NOT NULL,
    explanation TEXT,
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS user_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    lesson_id INTEGER NOT NULL,
    completed INTEGER DEFAULT 0,
    score INTEGER DEFAULT 0,
    xp_earned INTEGER DEFAULT 0,
    attempts INTEGER DEFAULT 0,
    completed_at DATETIME,
    UNIQUE(user_id, lesson_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (lesson_id) REFERENCES lessons(id)
  );
  CREATE TABLE IF NOT EXISTS user_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE NOT NULL,
    total_xp INTEGER DEFAULT 0,
    streak_days INTEGER DEFAULT 0,
    last_activity DATE,
    lessons_completed INTEGER DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL
  );
`);

// ─── SEED DATA ───────────────────────────────────────────────────────────────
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

  const addLesson = (data, order) => {
    const r = insLesson.run(a1Id, data.sq, data.en, data.desc, data.emoji, order, 25);
    const lid = r.lastInsertRowid;
    data.vocab.forEach((v,i) => insVocab.run(lid,v[0],v[1],v[2]||'📝',v[3]||'',v[4]||'',i));
    if (data.gram) insGram.run(lid, data.gram[0], data.gram[1], data.gram[2]||'');
    data.ex.forEach((e,i) => insEx.run(lid,e[0],e[1],JSON.stringify(e[2]),e[3],e[4]||'',i));
  };

  // ── Lesson 1: Përshëndetjet ──
  addLesson({
    sq:'Përshëndetjet', en:'Greetings', desc:'Mëso si të përshëndesësh në anglisht', emoji:'👋',
    vocab:[
      ['Hello','Përshëndetje','👋','Hello! How are you?','Përshëndetje! Si jeni?'],
      ['Hi','Hej / Ej','😊','Hi there!','Hej ti!'],
      ['Good morning','Mirëmëngjes','🌅','Good morning, teacher!','Mirëmëngjes, mësues!'],
      ['Good afternoon','Mirëdita','☀️','Good afternoon, everyone.','Mirëdita të gjithëve.'],
      ['Good evening','Mirëmbrëma','🌆','Good evening, sir.','Mirëmbrëma, zotëri.'],
      ['Good night','Natën e mirë','🌙','Good night, sleep well.','Natën e mirë, fli mirë.'],
      ['Goodbye','Mirupafshim','🤝','Goodbye, see you tomorrow!','Mirupafshim, shihemi nesër!'],
      ['Thank you','Faleminderit','🙏','Thank you very much!','Faleminderit shumë!'],
      ['Please','Ju lutem','🤲','Please help me.','Ju lutem më ndihmoni.'],
      ['Sorry','Më falni','😔','I am sorry for being late.','Më falni që vonova.'],
      ["You're welcome","S'ka përse",'😊',"You're welcome!"," S'ka përse!"],
      ['Excuse me','Më falni (vëmendje)','🙋','Excuse me, where is the station?','Më falni, ku është stacioni?'],
    ],
    gram:['Përshëndetjet sipas kohës','Në anglisht përshëndetjet ndryshojnë sipas kohës:\n• Good morning – mëngjes (deri 12:00)\n• Good afternoon – pasdite (12:00–18:00)\n• Good evening – mbrëmje\n• Good night – vetëm kur po largohemi ose flemë\n"Hello" dhe "Hi" përdoren gjatë gjithë ditës.','Hello = Përshëndetje\nGoodbye = Mirupafshim\nThank you = Faleminderit'],
    ex:[
      ['multiple_choice','Si thuhet "Mirëmëngjes" në anglisht?',['Good night','Good morning','Good evening','Hello'],'Good morning','Good morning = Mirëmëngjes, përdoret para mesditës.'],
      ['multiple_choice','Çfarë do të thotë "Thank you"?',['Ju lutem','Mirupafshim','Faleminderit','Më falni'],'Faleminderit','Thank you = Faleminderit.'],
      ['multiple_choice','Si thuhet "Natën e mirë"?',['Good afternoon','Good morning','Good evening','Good night'],'Good night','Good night = Natën e mirë.'],
      ['fill_blank','___ morning! (Mirëmëngjes)',['Hi','Good','Hello','Bye'],'Good','Good morning = Mirëmëngjes.'],
      ['fill_blank','Good ___! (kur po ikim natën)',['morning','evening','night','day'],'night','Good night thuhet kur po ikim natën.'],
      ['multiple_choice','Çfarë do të thotë "Excuse me"?',['Faleminderit','Mirupafshim','Më falni','Hej'],'Më falni','Excuse me tërheq vëmendjen e dikujt.'],
      ['multiple_choice','Cila është forma joformale e "Hello"?',['Goodbye','Hi','Good morning','Please'],'Hi','Hi është forma joformale e Hello.'],
      ['fill_blank','___ you very much! (Faleminderit shumë!)',['Sorry','Please','Thank','Excuse'],'Thank','Thank you = Faleminderit.'],
    ]
  },1);

  // ── Lesson 2: Prezantimi ──
  addLesson({
    sq:'Prezantimi', en:'Introductions', desc:'Prezantohu dhe njoh të tjerët', emoji:'🧑',
    vocab:[
      ['My name is...','Emri im është...','📛','My name is Besnik.','Emri im është Besnik.'],
      ['I am...','Unë jam...','🙋','I am a student.','Unë jam student.'],
      ["I'm from...",'Jam nga...','🌍',"I'm from Kosovo.",'Jam nga Kosova.'],
      ['I live in...','Jetoj në...','🏠','I live in Pristina.','Jetoj në Prishtinë.'],
      ['I am ... years old','Unë jam ... vjeç','🎂','I am twenty years old.','Unë jam njëzet vjeç.'],
      ['Nice to meet you','Gëzohem që ju takoj','🤝','Nice to meet you, Anna!','Gëzohem që të takoj, Ana!'],
      ['What is your name?','Si ju quajnë?','❓','What is your name?','Si ju quajnë?'],
      ['How old are you?','Sa vjeç jeni?','🎂','How old are you?','Sa vjeç jeni?'],
      ['Where are you from?','Nga jeni?','🌍','Where are you from?','Nga jeni?'],
      ['Do you speak English?','Flisni anglisht?','🗣️','Do you speak English?','Flisni anglisht?'],
      ['Yes','Po','✅','Yes, I do.','Po, flas.'],
      ['No','Jo','❌',"No, I don't.",'Jo, nuk flas.'],
    ],
    gram:['Folja "to be" - jam/je/është','Folja "to be" është folja bazë:\n• I am = Unë jam (I\'m)\n• You are = Ti je (You\'re)\n• He/She is = Ai/Ajo është\n• We are = Ne jemi\n• They are = Ata janë\n\nShembuj:\nI am Albanian. (Unë jam shqiptar.)\nShe is a doctor. (Ajo është mjeke.)','I am = Unë jam\nYou are = Ti je\nHe is = Ai është'],
    ex:[
      ['multiple_choice','Si thuhet "Emri im është..." në anglisht?',['I am from...','My name is...','I live in...','Nice to meet you'],'My name is...','My name is = Emri im është.'],
      ['multiple_choice','Çfarë do të thotë "Nice to meet you"?',['Mirupafshim','Gëzohem që ju takoj','Sa vjeç jeni?','Nga jeni?'],'Gëzohem që ju takoj','Nice to meet you thuhet kur takojmë dikë për herë të parë.'],
      ['fill_blank','I ___ from Kosovo. (Jam nga Kosova.)',['am','is','are','be'],'am','Me I përdorim am.'],
      ['multiple_choice','Si pyesim "Sa vjeç jeni?" në anglisht?',['Where are you from?','What is your name?','How old are you?','Do you speak English?'],'How old are you?','How old are you = Sa vjeç jeni?'],
      ['fill_blank','My ___ is Besnik.',['name','age','from','live'],'name','My name is = Emri im është.'],
      ['multiple_choice','Çfarë do të thotë "I live in Tirana"?',['Jam nga Tirana','Jetoj në Tiranë','Emri im është Tirana','Shkova në Tiranë'],'Jetoj në Tiranë','I live in = Jetoj në.'],
      ['fill_blank','She ___ a teacher. (Ajo është mësuese.)',['am','are','is','be'],'is','Me She/He/It përdorim is.'],
      ['multiple_choice','Si thuhet "Flisni anglisht?" në anglisht?',['Where are you from?','Do you speak English?','How old are you?','What is your name?'],'Do you speak English?','Do you speak English = Flisni anglisht?'],
    ]
  },2);

  // ── Lesson 3: Numrat 1-10 ──
  addLesson({
    sq:'Numrat 1-10', en:'Numbers 1-10', desc:'Numrat bazë nga 1 deri 10', emoji:'🔢',
    vocab:[
      ['One','Një','1️⃣','I have one book.','Kam një libër.'],
      ['Two','Dy','2️⃣','I have two cats.','Kam dy mace.'],
      ['Three','Tre','3️⃣','Three birds.','Tre zogj.'],
      ['Four','Katër','4️⃣','Four chairs.','Katër karrige.'],
      ['Five','Pesë','5️⃣','Five fingers.','Pesë gishta.'],
      ['Six','Gjashtë','6️⃣','Six apples.','Gjashtë mollë.'],
      ['Seven','Shtatë','7️⃣','Seven days.','Shtatë ditë.'],
      ['Eight','Tetë','8️⃣','Eight hours.','Tetë orë.'],
      ['Nine','Nëntë','9️⃣','Nine students.','Nëntë studentë.'],
      ['Ten','Dhjetë','🔟','Ten minutes.','Dhjetë minuta.'],
    ],
    gram:['Numrat kardinalë 1-10','Numrat në anglisht nuk ndryshojnë sipas gjinisë:\n• one, two, three, four, five\n• six, seven, eight, nine, ten\n\nPërdorimi:\nI have THREE brothers. (Kam TRE vëllezër.)\nShe is FIVE years old. (Ajo është PESË vjeçe.)','One dog = Një qen\nTwo cats = Dy mace\nThree books = Tre libra'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Five"?',['Tre','Katër','Pesë','Gjashtë'],'Pesë','Five = Pesë.'],
      ['multiple_choice','Si thuhet "Shtatë" në anglisht?',['Six','Seven','Eight','Nine'],'Seven','Seven = Shtatë.'],
      ['multiple_choice','Çfarë do të thotë "Ten"?',['Nëntë','Tetë','Shtatë','Dhjetë'],'Dhjetë','Ten = Dhjetë.'],
      ['fill_blank','I have ___ cats. (Kam dy mace.)',['one','two','three','four'],'two','Two = Dy.'],
      ['multiple_choice','Si thuhet "Katër" në anglisht?',['Three','Four','Five','Six'],'Four','Four = Katër.'],
      ['fill_blank','___ days in a week. (Shtatë ditë në javë.)',['Six','Seven','Eight','Nine'],'Seven','Seven = Shtatë.'],
      ['multiple_choice','Çfarë do të thotë "Eight"?',['Gjashtë','Shtatë','Tetë','Nëntë'],'Tetë','Eight = Tetë.'],
      ['multiple_choice','Si thuhet "Nëntë" në anglisht?',['Seven','Eight','Nine','Ten'],'Nine','Nine = Nëntë.'],
    ]
  },3);

  // ── Lesson 4: Numrat 11-100 ──
  addLesson({
    sq:'Numrat 11-100', en:'Numbers 11-100', desc:'Numrat nga 11 deri 100', emoji:'📊',
    vocab:[
      ['Eleven','Njëmbëdhjetë','1️⃣1️⃣','Eleven students.','Njëmbëdhjetë studentë.'],
      ['Twelve','Dymbëdhjetë','1️⃣2️⃣','Twelve months.','Dymbëdhjetë muaj.'],
      ['Thirteen','Trembëdhjetë','1️⃣3️⃣','Thirteen chairs.','Trembëdhjetë karrige.'],
      ['Fourteen','Katërmbëdhjetë','1️⃣4️⃣','Fourteen days.','Katërmbëdhjetë ditë.'],
      ['Fifteen','Pesëmbëdhjetë','1️⃣5️⃣','Fifteen minutes.','Pesëmbëdhjetë minuta.'],
      ['Twenty','Njëzet','2️⃣0️⃣','Twenty years old.','Njëzet vjeç.'],
      ['Thirty','Tridhjetë','3️⃣0️⃣','Thirty dollars.','Tridhjetë dollarë.'],
      ['Forty','Dyzet','4️⃣0️⃣','Forty cars.','Dyzet makina.'],
      ['Fifty','Pesëdhjetë','5️⃣0️⃣','Fifty people.','Pesëdhjetë njerëz.'],
      ['One hundred','Njëqind','💯','One hundred euros.','Njëqind euro.'],
    ],
    gram:['Numrat 11-100','Rregulla:\n• 11-19: njëmbëdhjetë, dymbëdhjetë... (eleven, twelve, thirteen, -teen)\n• 20,30,40...: njëzet, tridhjetë... (twenty, thirty, forty, fifty, sixty, seventy, eighty, ninety)\n• Numra të përbërë: 21 = twenty-one, 35 = thirty-five\n\nKujdes: thirteen (13) ≠ thirty (30)','Twenty-one = 21\nThirty-five = 35\nForty-two = 42'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Twelve"?',['Njëmbëdhjetë','Dymbëdhjetë','Trembëdhjetë','Katërmbëdhjetë'],'Dymbëdhjetë','Twelve = Dymbëdhjetë = 12.'],
      ['multiple_choice','Si thuhet "Njëzet" në anglisht?',['Twelve','Twenty','Thirty','Forty'],'Twenty','Twenty = Njëzet = 20.'],
      ['multiple_choice','Çfarë do të thotë "Fifty"?',['Tridhjetë','Dyzet','Pesëdhjetë','Gjashtëdhjetë'],'Pesëdhjetë','Fifty = Pesëdhjetë = 50.'],
      ['fill_blank','She is ___ years old. (Ajo është njëzet vjeçe.)',['twelve','twenty','thirty','forty'],'twenty','Twenty = Njëzet.'],
      ['multiple_choice','Si thuhet "Njëqind" në anglisht?',['Fifty','Sixty','Hundred','One hundred'],'One hundred','One hundred = Njëqind = 100.'],
      ['fill_blank','___ months in a year. (Dymbëdhjetë muaj në vit.)',['Ten','Eleven','Twelve','Thirteen'],'Twelve','Twelve = Dymbëdhjetë.'],
      ['multiple_choice','Çfarë do të thotë "Fifteen"?',['Trembëdhjetë','Katërmbëdhjetë','Pesëmbëdhjetë','Gjashtëmbëdhjetë'],'Pesëmbëdhjetë','Fifteen = Pesëmbëdhjetë = 15.'],
      ['multiple_choice','Si thuhet "Tridhjetë" në anglisht?',['Twenty','Thirty','Forty','Fifty'],'Thirty','Thirty = Tridhjetë = 30.'],
    ]
  },4);

  // ── Lesson 5: Ngjyrat ──
  addLesson({
    sq:'Ngjyrat', en:'Colors', desc:'Mëso ngjyrat bazë në anglisht', emoji:'🎨',
    vocab:[
      ['Red','E kuqe','🔴','The apple is red.','Molla është e kuqe.'],
      ['Blue','Blu / E kaltër','🔵','The sky is blue.','Qielli është blu.'],
      ['Green','E gjelbër','🟢','The grass is green.','Bari është i gjelbër.'],
      ['Yellow','E verdhë','🟡','The sun is yellow.','Dielli është i verdhë.'],
      ['Black','E zezë','⚫','The cat is black.','Macja është e zezë.'],
      ['White','E bardhë','⚪','The snow is white.','Bora është e bardhë.'],
      ['Orange','Portokalli','🟠','The orange is orange.','Portokalli është portokalli.'],
      ['Purple','Vjollcë','🟣','The flower is purple.','Lule është vjollcë.'],
      ['Pink','Rozë','🩷','The dress is pink.','Fustani është rozë.'],
      ['Brown','Kafe / Ngjyrë kafe','🟤','The dog is brown.','Qeni është ngjyrë kafe.'],
      ['Gray','Gri','🩶','The car is gray.','Makina është gri.'],
    ],
    gram:['Mbiemrat e ngjyrës','Ngjyrat në anglisht janë mbiemra dhe vendosen PARA emrit:\n• a RED apple (jo "an apple red")\n• a BLUE car\n• GREEN eyes\n\nNgjyrat nuk ndryshojnë sipas gjinisë:RED apple, RED car, RED house (jo "e kuqe / i kuq")','a blue car = një makinë blu\na red apple = një mollë e kuqe\ngreen eyes = sy të gjelbër'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Green"?',['E kuqe','Blu','E gjelbër','E verdhë'],'E gjelbër','Green = E gjelbër.'],
      ['multiple_choice','Si thuhet "E zezë" në anglisht?',['White','Gray','Brown','Black'],'Black','Black = E zezë.'],
      ['multiple_choice','Çfarë ngjyrë është "Yellow"?',['Portokalli','E verdhë','Rozë','Vjollcë'],'E verdhë','Yellow = E verdhë.'],
      ['fill_blank','The sky is ___. (Qielli është blu.)',['red','green','blue','black'],'blue','Blue = Blu.'],
      ['multiple_choice','Si thuhet "E bardhë" në anglisht?',['Gray','Black','White','Brown'],'White','White = E bardhë.'],
      ['fill_blank','The apple is ___. (Molla është e kuqe.)',['blue','red','green','yellow'],'red','Red = E kuqe.'],
      ['multiple_choice','Çfarë do të thotë "Purple"?',['Portokalli','Rozë','Vjollcë','Kafe'],'Vjollcë','Purple = Vjollcë.'],
      ['multiple_choice','Si thuhet "Portokalli" në anglisht?',['Pink','Orange','Brown','Red'],'Orange','Orange = Portokalli.'],
    ]
  },5);

  // ── Lesson 6: Familja ──
  addLesson({
    sq:'Familja', en:'Family', desc:'Anëtarët e familjes', emoji:'👨‍👩‍👧‍👦',
    vocab:[
      ['Mother / Mom','Nëna / Mami','👩','My mother is kind.','Nëna ime është e mirë.'],
      ['Father / Dad','Babai / Dadi','👨','My father works hard.','Babai im punon shumë.'],
      ['Sister','Motra','👧','I have one sister.','Kam një motër.'],
      ['Brother','Vëllai','👦','My brother is tall.','Vëllai im është i gjatë.'],
      ['Grandmother','Gjyshja','👵','My grandmother cooks well.','Gjyshja ime gatuon mirë.'],
      ['Grandfather','Gjyshi','👴','My grandfather is old.','Gjyshi im është i moshuar.'],
      ['Aunt','Tezja / Halla','👩','My aunt lives in London.','Tezja ime jeton në Londër.'],
      ['Uncle','Xhaxhai / Daja','👨','My uncle has a car.','Xhaxhai im ka makinë.'],
      ['Son','Djali','👦','She has one son.','Ajo ka një djalë.'],
      ['Daughter','Vajza','👧','He has two daughters.','Ai ka dy vajza.'],
      ['Husband','Burri','🤵','Her husband is a doctor.','Burri i saj është mjek.'],
      ['Wife','Gruaja','👰','His wife is a teacher.','Gruaja e tij është mësuese.'],
    ],
    gram:['Zotësia me apostrofi - Genitive','Për të treguar se diçka i takon dikujt, shtojmë "\'s":\n• My mother\'s house (Shtëpia e nënës sime)\n• My father\'s car (Makina e babait tim)\n• My sister\'s book (Libri i motrës sime)\n\nFamilia ime = My family\nFamilia e saj = Her family','My mother = Nëna ime\nHis brother = Vëllai i tij\nHer sister = Motra e saj'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Mother"?',['Motra','Nëna','Gjyshja','Tezja'],'Nëna','Mother = Nëna.'],
      ['multiple_choice','Si thuhet "Vëllai" në anglisht?',['Sister','Son','Brother','Uncle'],'Brother','Brother = Vëllai.'],
      ['multiple_choice','Çfarë do të thotë "Grandfather"?',['Gjyshja','Babai','Gjyshi','Xhaxhai'],'Gjyshi','Grandfather = Gjyshi.'],
      ['fill_blank','I have one ___. (Kam një motër.)',['brother','sister','son','daughter'],'sister','Sister = Motra.'],
      ['multiple_choice','Si thuhet "Vajza" në anglisht?',['Wife','Sister','Daughter','Aunt'],'Daughter','Daughter = Vajza.'],
      ['multiple_choice','Çfarë do të thotë "Uncle"?',['Xhaxhai/Daja','Tezja/Halla','Gjyshi','Burri'],'Xhaxhai/Daja','Uncle = Xhaxhai ose Daja.'],
      ['fill_blank','Her ___ is a doctor. (Burri i saj është mjek.)',['son','uncle','husband','brother'],'husband','Husband = Burri.'],
      ['multiple_choice','Si thuhet "Gjyshja" në anglisht?',['Grandfather','Mother','Aunt','Grandmother'],'Grandmother','Grandmother = Gjyshja.'],
    ]
  },6);

  // ── Lesson 7: Trupi i Njeriut ──
  addLesson({
    sq:'Trupi i Njeriut', en:'Body Parts', desc:'Pjesët e trupit të njeriut', emoji:'🧍',
    vocab:[
      ['Head','Koka','🗣️','My head hurts.','Koka më dhemb.'],
      ['Eye','Syri','👁️','She has blue eyes.','Ajo ka sy blu.'],
      ['Ear','Veshi','👂','I can hear with my ears.','Dëgjoj me veshët.'],
      ['Nose','Hunda','👃','My nose is cold.','Hunda ime është e ftohtë.'],
      ['Mouth','Goja','👄','Open your mouth.','Hap gojën.'],
      ['Hand','Dora','✋','Wash your hands.','Laj duart.'],
      ['Arm','Krahu','💪','He has strong arms.','Ai ka krahë të fortë.'],
      ['Leg','Këmba','🦵','My leg hurts.','Këmba më dhemb.'],
      ['Foot','Këmba (shputë)','🦶','My foot is big.','Shputa ime është e madhe.'],
      ['Hair','Floku','💇','She has long hair.','Ajo ka flokë të gjatë.'],
      ['Heart','Zemra','❤️','The heart pumps blood.','Zemra pompon gjakun.'],
      ['Back','Shpina','🫀','My back hurts.','Shpina më dhemb.'],
    ],
    gram:['My, Your, His, Her - Pronominale zotëruese','Për të treguar zotësi:\n• My hand (Dora ime)\n• Your eye (Syri yt)\n• His leg (Këmba e tij)\n• Her hair (Floku i saj)\n• Our body (Trupi ynë)\n• Their arms (Krahët e tyre)\n\nKëto fjalë vendosen PARA emrit.','My head = Koka ime\nYour hand = Dora jote\nHis foot = Shputa e tij'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Head"?',['Dora','Këmba','Koka','Shpina'],'Koka','Head = Koka.'],
      ['multiple_choice','Si thuhet "Veshi" në anglisht?',['Eye','Ear','Nose','Mouth'],'Ear','Ear = Veshi.'],
      ['multiple_choice','Çfarë do të thotë "Hand"?',['Krahu','Dora','Këmba','Goja'],'Dora','Hand = Dora.'],
      ['fill_blank','My ___ hurts. (Koka më dhemb.)',['ear','eye','head','nose'],'head','Head = Koka.'],
      ['multiple_choice','Si thuhet "Floku" në anglisht?',['Heart','Back','Foot','Hair'],'Hair','Hair = Floku.'],
      ['fill_blank','Wash your ___. (Laj duart.)',['feet','legs','hands','arms'],'hands','Hands = Duart (shumës i hand).'],
      ['multiple_choice','Çfarë do të thotë "Leg"?',['Krahu','Dora','Këmba','Shpina'],'Këmba','Leg = Këmba.'],
      ['multiple_choice','Si thuhet "Syri" në anglisht?',['Ear','Eye','Nose','Mouth'],'Eye','Eye = Syri.'],
    ]
  },7);

  // ── Lesson 8: Kafshët ──
  addLesson({
    sq:'Kafshët', en:'Animals', desc:'Kafshët shtëpiake dhe egër', emoji:'🐾',
    vocab:[
      ['Dog','Qeni','🐕','The dog is friendly.','Qeni është miqësor.'],
      ['Cat','Macja','🐈','The cat sleeps all day.','Macja fle gjithë ditën.'],
      ['Bird','Zogu','🐦','The bird sings.','Zogu këndon.'],
      ['Fish','Peshku','🐟','I have a fish.','Kam një peshk.'],
      ['Horse','Kali','🐴','The horse runs fast.','Kali vrap shpejt.'],
      ['Cow','Lopa','🐄','The cow gives milk.','Lopa jep qumësht.'],
      ['Pig','Derri','🐷','The pig is pink.','Derri është rozë.'],
      ['Chicken','Pula','🐔','The chicken lays eggs.','Pula bën vezë.'],
      ['Sheep','Delia','🐑','The sheep has wool.','Delia ka lesh.'],
      ['Rabbit','Lepuri','🐰','The rabbit is white.','Lepuri është i bardhë.'],
      ['Lion','Luani','🦁','The lion is the king.','Luani është mbreti.'],
      ['Elephant','Elefanti','🐘','The elephant is big.','Elefanti është i madh.'],
    ],
    gram:['Shumësi i rregullt - Regular Plural','Shumësi formohet zakonisht duke shtuar -s:\n• dog → dogs (qentë)\n• cat → cats (macet)\n• bird → birds (zogjtë)\n\nPas -s, -sh, -ch, -x shtojmë -es:\n• fox → foxes\n\nPashme: fish → fish (peshqit - pa ndryshim)\n          sheep → sheep (delet - pa ndryshim)','one dog → two dogs\none cat → three cats\none bird → many birds'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Dog"?',['Macja','Qeni','Zogu','Peshku'],'Qeni','Dog = Qeni.'],
      ['multiple_choice','Si thuhet "Pula" në anglisht?',['Horse','Cow','Pig','Chicken'],'Chicken','Chicken = Pula.'],
      ['multiple_choice','Çfarë do të thotë "Lion"?',['Elefanti','Lepuri','Luani','Kali'],'Luani','Lion = Luani.'],
      ['fill_blank','The ___ gives milk. (Lopa jep qumësht.)',['dog','cat','cow','pig'],'cow','Cow = Lopa.'],
      ['multiple_choice','Si thuhet "Delia" në anglisht?',['Pig','Sheep','Rabbit','Chicken'],'Sheep','Sheep = Delia.'],
      ['fill_blank','The ___ is white. (Lepuri është i bardhë.)',['cat','rabbit','sheep','dog'],'rabbit','Rabbit = Lepuri.'],
      ['multiple_choice','Çfarë do të thotë "Elephant"?',['Luani','Kali','Elefanti','Zogu'],'Elefanti','Elephant = Elefanti.'],
      ['multiple_choice','Si thuhet "Kali" në anglisht?',['Dog','Fish','Bird','Horse'],'Horse','Horse = Kali.'],
    ]
  },8);

  // ── Lesson 9: Ushqimi & Pijet ──
  addLesson({
    sq:'Ushqimi & Pijet', en:'Food & Drinks', desc:'Ushqimet dhe pijet e zakonshme', emoji:'🍎',
    vocab:[
      ['Bread','Buka','🍞','I eat bread every morning.','Ha bukë çdo mëngjes.'],
      ['Milk','Qumështi','🥛','Milk is healthy.','Qumështi është i shëndetshëm.'],
      ['Egg','Veza','🥚','I eat two eggs.','Ha dy vezë.'],
      ['Rice','Orizi','🍚','We eat rice for lunch.','Hamë oriz për drekë.'],
      ['Meat','Mishi','🥩','He likes meat.','Ai pëlqen mishin.'],
      ['Apple','Molla','🍎','The apple is red.','Molla është e kuqe.'],
      ['Banana','Banania','🍌','Bananas are yellow.','Bananet janë të verdha.'],
      ['Water','Uji','💧','Drink more water.','Pi më shumë ujë.'],
      ['Juice','Lëngu','🧃','I drink orange juice.','Pi lëng portokalli.'],
      ['Coffee','Kafja','☕','I drink coffee in the morning.','Pi kafe në mëngjes.'],
      ['Tea','Çaji','🍵','She drinks tea.','Ajo pi çaj.'],
      ['Pizza','Pica','🍕','I love pizza.','Dua picën.'],
    ],
    gram:['I like / I don\'t like - Shprehja e preferencës','Për të shprehur preference:\n• I like coffee. (Më pëlqen kafja.)\n• I don\'t like milk. (Nuk më pëlqen qumështi.)\n• Do you like pizza? (Të pëlqen pica?)\n• Yes, I like it! / No, I don\'t like it.\n\nMe shumës:\n• I like apples. (Më pëlqejnë mollët.)','I like tea. = Më pëlqen çaji.\nI don\'t like coffee. = Nuk më pëlqen kafja.\nDo you like pizza? = Të pëlqen pica?'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Bread"?',['Orizi','Mishi','Buka','Veza'],'Buka','Bread = Buka.'],
      ['multiple_choice','Si thuhet "Uji" në anglisht?',['Juice','Milk','Tea','Water'],'Water','Water = Uji.'],
      ['multiple_choice','Çfarë do të thotë "Apple"?',['Banania','Molla','Portokalli','Dardha'],'Molla','Apple = Molla.'],
      ['fill_blank','I drink ___ in the morning. (Pi kafe në mëngjes.)',['tea','juice','coffee','water'],'coffee','Coffee = Kafja.'],
      ['multiple_choice','Si thuhet "Qumështi" në anglisht?',['Water','Juice','Milk','Tea'],'Milk','Milk = Qumështi.'],
      ['fill_blank','I eat two ___. (Ha dy vezë.)',['breads','milks','eggs','meats'],'eggs','Eggs = Vezë (shumës).'],
      ['multiple_choice','Çfarë do të thotë "Rice"?',['Mishi','Buka','Veza','Orizi'],'Orizi','Rice = Orizi.'],
      ['multiple_choice','Si thuhet "Çaji" në anglisht?',['Coffee','Juice','Tea','Milk'],'Tea','Tea = Çaji.'],
    ]
  },9);

  // ── Lesson 10: Shtëpia ──
  addLesson({
    sq:'Shtëpia', en:'The Home', desc:'Dhomat dhe gjërat në shtëpi', emoji:'🏠',
    vocab:[
      ['House','Shtëpia','🏠','I live in a big house.','Jetoj në një shtëpi të madhe.'],
      ['Room','Dhoma','🚪','This room is big.','Kjo dhomë është e madhe.'],
      ['Kitchen','Kuzhina','🍳','She cooks in the kitchen.','Ajo gatuon në kuzhinë.'],
      ['Bathroom','Banja','🚿','The bathroom is upstairs.','Banja është lart.'],
      ['Bedroom','Dhoma e gjumit','🛏️','My bedroom is clean.','Dhoma ime e gjumit është e pastër.'],
      ['Living room','Dhoma e ndenjjes','🛋️','We watch TV in the living room.','Shohim TV në dhomën e ndenjjes.'],
      ['Door','Dera','🚪','Close the door.','Mbyll derën.'],
      ['Window','Dritarja','🪟','Open the window.','Hap dritaren.'],
      ['Table','Tavolina','🪑','The food is on the table.','Ushqimi është mbi tavolinë.'],
      ['Chair','Karrigia','🪑','Sit on the chair.','Ulu mbi karrige.'],
      ['Bed','Krevati','🛏️','The bed is comfortable.','Krevati është komod.'],
      ['Sofa','Divani','🛋️','The sofa is soft.','Divani është i butë.'],
    ],
    gram:['Parafjalët e vendit - Prepositions of place','Tregojmë ku ndodhet diçka:\n• ON the table (mbi tavolinë)\n• IN the room (në dhomë)\n• UNDER the bed (nën krevat)\n• NEXT TO the door (pranë derës)\n• IN FRONT OF the house (para shtëpisë)\n• BEHIND the chair (prapa karriges)','The book is ON the table.\nThe cat is UNDER the chair.\nThe key is IN the drawer.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Kitchen"?',['Banja','Dhoma e gjumit','Kuzhina','Dhoma e ndenjjes'],'Kuzhina','Kitchen = Kuzhina.'],
      ['multiple_choice','Si thuhet "Dritarja" në anglisht?',['Door','Chair','Table','Window'],'Window','Window = Dritarja.'],
      ['multiple_choice','Çfarë do të thotë "Bed"?',['Divani','Karrigia','Tavolina','Krevati'],'Krevati','Bed = Krevati.'],
      ['fill_blank','Close the ___. (Mbyll derën.)',['window','table','door','chair'],'door','Door = Dera.'],
      ['multiple_choice','Si thuhet "Dhoma e gjumit" në anglisht?',['Kitchen','Living room','Bathroom','Bedroom'],'Bedroom','Bedroom = Dhoma e gjumit.'],
      ['fill_blank','The food is on the ___. (Ushqimi është mbi tavolinë.)',['chair','sofa','bed','table'],'table','Table = Tavolina.'],
      ['multiple_choice','Çfarë do të thotë "Bathroom"?',['Kuzhina','Banja','Dhoma','Shtëpia'],'Banja','Bathroom = Banja.'],
      ['multiple_choice','Si thuhet "Divani" në anglisht?',['Table','Chair','Bed','Sofa'],'Sofa','Sofa = Divani.'],
    ]
  },10);

  // ── Lesson 11: Veshmbathja ──
  addLesson({
    sq:'Veshmbathja', en:'Clothes', desc:'Rrobat dhe aksesarët', emoji:'👗',
    vocab:[
      ['Shirt','Këmisha','👕','He wears a white shirt.','Ai vesh një këmishë të bardhë.'],
      ['Pants / Trousers','Pantallona','👖','I wear black pants.','Vesh pantallona të zeza.'],
      ['Dress','Fustani','👗','She wears a red dress.','Ajo vesh një fustan të kuq.'],
      ['Shoes','Këpucët','👟','My shoes are new.','Këpucët e mia janë të reja.'],
      ['Socks','Çorapet','🧦','I wear white socks.','Vesh çorape të bardha.'],
      ['Jacket','Xhaketa','🧥','Take your jacket, it is cold.','Merr xhaketën, është ftohtë.'],
      ['Hat','Kapela','🎩','She wears a big hat.','Ajo vesh një kapelë të madhe.'],
      ['Coat','Pallto','🧥','I need a warm coat.','Më duhet një pallto e ngrohtë.'],
      ['T-shirt','Bluzë','👕','He wears a blue t-shirt.','Ai vesh një bluzë blu.'],
      ['Skirt','Fundi','👗','She has a short skirt.','Ajo ka një fund të shkurtër.'],
      ['Gloves','Dorashkat','🧤','I wear gloves in winter.','Vesh dorashka në dimër.'],
      ['Scarf','Shalli','🧣','The scarf is warm.','Shalli është i ngrohtë.'],
    ],
    gram:['Wear, Put on, Take off - Foljet e veshjes','• WEAR = mbaj veshur (gjendje)\n  I wear glasses. (Mbaj syze.)\n\n• PUT ON = vesh (veprim)\n  Put on your coat! (Vishu palltot!)\n\n• TAKE OFF = heq (veprim)\n  Take off your shoes. (Hiqni këpucët.)\n\nNgjyra + rrobë:\na RED shirt = një këmishë e kuqe\nBLACK pants = pantallona të zeza','I wear a jacket. = Mbaj xhaketë.\nPut on your hat! = Vishu kapelën!\nTake off your coat. = Hiq palltot.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Shoes"?',['Çorapet','Dorashkat','Këpucët','Shalli'],'Këpucët','Shoes = Këpucët.'],
      ['multiple_choice','Si thuhet "Xhaketa" në anglisht?',['Coat','Hat','Jacket','Scarf'],'Jacket','Jacket = Xhaketa.'],
      ['multiple_choice','Çfarë do të thotë "Dress"?',['Fundi','Bluzë','Fustani','Këmisha'],'Fustani','Dress = Fustani.'],
      ['fill_blank','I wear black ___. (Vesh pantallona të zeza.)',['shoes','socks','pants','shirts'],'pants','Pants = Pantallona.'],
      ['multiple_choice','Si thuhet "Çorapet" në anglisht?',['Gloves','Scarf','Hat','Socks'],'Socks','Socks = Çorapet.'],
      ['fill_blank','Take your ___, it is cold. (Merr xhaketën, është ftohtë.)',['hat','scarf','jacket','coat'],'jacket','Jacket = Xhaketa.'],
      ['multiple_choice','Çfarë do të thotë "Hat"?',['Shalli','Kapela','Dorashkat','Çorapet'],'Kapela','Hat = Kapela.'],
      ['multiple_choice','Si thuhet "Pallto" në anglisht?',['Jacket','Shirt','Dress','Coat'],'Coat','Coat = Pallto.'],
    ]
  },11);

  // ── Lesson 12: Ditët e Javës ──
  addLesson({
    sq:'Ditët e Javës', en:'Days of the Week', desc:'Ditët dhe koha', emoji:'📅',
    vocab:[
      ['Monday','E Hënë','1️⃣','School starts on Monday.','Shkolla fillon të Hënën.'],
      ['Tuesday','E Martë','2️⃣','I have English on Tuesday.','Kam anglisht të Martën.'],
      ['Wednesday','E Mërkurë','3️⃣','Wednesday is the middle of the week.','E Mërkura është mesi i javës.'],
      ['Thursday','E Enjte','4️⃣','We meet on Thursday.','Takohemi të Enjten.'],
      ['Friday','E Premte','5️⃣','Friday is the last school day.','E Premtja është dita e fundit e shkollës.'],
      ['Saturday','E Shtunë','6️⃣','We rest on Saturday.','Pushojmë të Shtunën.'],
      ['Sunday','E Diel','7️⃣','Sunday is a day off.','E Diela është ditë pushimi.'],
      ['Today','Sot','📆','Today is Monday.','Sot është e Hënë.'],
      ['Tomorrow','Nesër','➡️','Tomorrow is Tuesday.','Nesër është e Martë.'],
      ['Yesterday','Dje','⬅️','Yesterday was Sunday.','Dje ishte e Diel.'],
      ['Weekend','Fundjavë','🎉','I love the weekend.','Dua fundjavën.'],
      ['Week','Javë','📅','There are 7 days in a week.','Në javë ka 7 ditë.'],
    ],
    gram:['Ditët e javës - rregullat','• Ditët gjithmonë shkruhen me SHKRONJË TË MADHE: Monday (jo monday)\n• Për "të (ditën)" përdorim ON:\n  ON Monday, ON Friday\n• Javë = week (7 ditë)\n• Fundjavë = weekend (Shtunë + Diel)\n• Ditët e punës = weekdays (E Hënë - E Premte)','I go to school on Monday.\nI rest on Saturday.\nToday is Wednesday.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Friday"?',['E Enjte','E Premte','E Shtunë','E Diel'],'E Premte','Friday = E Premte.'],
      ['multiple_choice','Si thuhet "E Hënë" në anglisht?',['Tuesday','Wednesday','Monday','Thursday'],'Monday','Monday = E Hënë.'],
      ['multiple_choice','Çfarë do të thotë "Weekend"?',['Javë','Fundjavë','Sot','Nesër'],'Fundjavë','Weekend = Fundjavë (Shtunë + Diel).'],
      ['fill_blank','___ is the last school day. (E Premtja është dita e fundit.)',['Thursday','Friday','Saturday','Sunday'],'Friday','Friday = E Premte.'],
      ['multiple_choice','Si thuhet "Nesër" në anglisht?',['Today','Yesterday','Tomorrow','Week'],'Tomorrow','Tomorrow = Nesër.'],
      ['multiple_choice','Çfarë do të thotë "Wednesday"?',['E Martë','E Mërkurë','E Enjte','E Premte'],'E Mërkurë','Wednesday = E Mërkurë.'],
      ['fill_blank','Today is ___. (Sot është e Hënë.)',['Tuesday','Monday','Friday','Sunday'],'Monday','Monday = E Hënë.'],
      ['multiple_choice','Si thuhet "Dje" në anglisht?',['Today','Tomorrow','Yesterday','Week'],'Yesterday','Yesterday = Dje.'],
    ]
  },12);

  // ── Lesson 13: Muajt & Stinët ──
  addLesson({
    sq:'Muajt & Stinët', en:'Months & Seasons', desc:'12 muajt dhe 4 stinët', emoji:'📆',
    vocab:[
      ['January','Janar','❄️','January is cold.','Janari është i ftohtë.'],
      ['February','Shkurt','💕','February has 28 days.','Shkurti ka 28 ditë.'],
      ['March','Mars','🌱','Spring starts in March.','Pranvera fillon në Mars.'],
      ['April','Prill','🌸','Flowers bloom in April.','Lulet çelin në Prill.'],
      ['May','Maj','🌻','May is warm.','Maji është i ngrohtë.'],
      ['June','Qershor','☀️','Summer starts in June.','Vera fillon në Qershor.'],
      ['July','Korrik','🏖️','July is the hottest month.','Korriku është muaji më i nxehtë.'],
      ['August','Gusht','🌊','We swim in August.','Notojmë në Gusht.'],
      ['September','Shtator','🍂','School starts in September.','Shkolla fillon në Shtator.'],
      ['October','Tetor','🍁','Leaves fall in October.','Gjethet bien në Tetor.'],
      ['November','Nëntor','🌧️','November is rainy.','Nëntori është me shi.'],
      ['December','Dhjetor','🎄','Christmas is in December.','Krishtëlindja është në Dhjetor.'],
    ],
    gram:['Stinët dhe muajt','Katër stinët:\n• Spring (Pranvera) - Mars, Prill, Maj\n• Summer (Vera) - Qershor, Korrik, Gusht\n• Autumn/Fall (Vjeshta) - Shtator, Tetor, Nëntor\n• Winter (Dimri) - Dhjetor, Janar, Shkurt\n\nMuajt shkruhen me SHKRONJË TË MADHE:\nJanuary (jo january)\nMarch (jo march)\n\nPërdorim IN:\nIn January, In summer, In 2025','My birthday is in April.\nI love summer.\nSchool starts in September.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "December"?',['Nëntor','Tetor','Dhjetor','Shtator'],'Dhjetor','December = Dhjetor.'],
      ['multiple_choice','Si thuhet "Shtator" në anglisht?',['August','September','October','November'],'September','September = Shtator.'],
      ['multiple_choice','Cila stinë fillon në Mars?',['Summer','Autumn','Winter','Spring'],'Spring','Spring (Pranvera) fillon në Mars.'],
      ['fill_blank','School starts in ___. (Shkolla fillon në Shtator.)',['August','October','September','November'],'September','September = Shtator.'],
      ['multiple_choice','Çfarë do të thotë "July"?',['Qershor','Korrik','Gusht','Shtator'],'Korrik','July = Korrik.'],
      ['multiple_choice','Si thuhet "Dimri" në anglisht?',['Spring','Summer','Autumn','Winter'],'Winter','Winter = Dimri.'],
      ['fill_blank','January is ___. (Janari është i ftohtë.)',['hot','warm','cold','rainy'],'cold','Cold = I ftohtë.'],
      ['multiple_choice','Çfarë do të thotë "April"?',['Mars','Prill','Maj','Qershor'],'Prill','April = Prill.'],
    ]
  },13);

  // ── Lesson 14: Ora & Koha ──
  addLesson({
    sq:'Ora & Koha', en:'Time', desc:'Si të pyesësh dhe tregosh orën', emoji:'⏰',
    vocab:[
      ["What time is it?",'Sa është ora?','⏰',"What time is it?",'Sa është ora?'],
      ["It's one o'clock",'Është ora një','🕐',"It's one o'clock.",'Është ora një.'],
      ["It's two o'clock",'Është ora dy','🕑',"It's two o'clock.",'Është ora dy.'],
      ['Half past','E gjysma (30 min)','🕧',"It's half past three.",'Është ora tre e gjysëm.'],
      ['Quarter past','Çerek (15 min)','🕒',"It's quarter past four.",'Është ora katër e çerek.'],
      ['Quarter to','Çerek para','🕓',"It's quarter to five.",'Është pesë pa çerek.'],
      ['Morning','Mëngjesi','🌅','I wake up in the morning.','Zgjohem në mëngjes.'],
      ['Afternoon','Pasdita','☀️','I study in the afternoon.','Studioj pasdite.'],
      ['Evening','Mbrëmja','🌆','We eat in the evening.','Hamë mbrëmjen.'],
      ['Night','Nata','🌙','I sleep at night.','Fle natën.'],
      ['Hour','Ora (njësia)','⏱️','One hour has 60 minutes.','Një orë ka 60 minuta.'],
      ['Minute','Minuta','⏱️','One minute has 60 seconds.','Një minutë ka 60 sekonda.'],
    ],
    gram:["Si thuhet ora - Telling Time","Mënyrat e tregimit të orës:\n• O'clock = pikë e saktë: It's three o'clock (ora 3:00)\n• Half past = e gjysma: half past three (3:30)\n• Quarter past = e çerek: quarter past two (2:15)\n• Quarter to = pa çerek: quarter to four (3:45)\n\nPyetja: What time is it? = Sa është ora?\nPërgjigjja: It's [ora]","It's nine o'clock. = Është ora nëntë.\nIt's half past ten. = Është ora dhjetë e gjysëm.\nIt's quarter to eight. = Është tetë pa çerek."],
    ex:[
      ['multiple_choice','Si pyesim "Sa është ora?" në anglisht?',['How old are you?','What time is it?','Where are you?','What day is it?'],'What time is it?','What time is it? = Sa është ora?'],
      ['multiple_choice','Çfarë do të thotë "half past three"?',['Ora 3:00','Ora 3:15','Ora 3:30','Ora 3:45'],'Ora 3:30','Half past = e gjysma, pra 30 minuta.'],
      ['multiple_choice','Çfarë do të thotë "Morning"?',['Pasdita','Mbrëmja','Nata','Mëngjesi'],'Mëngjesi','Morning = Mëngjesi.'],
      ['fill_blank',"It's ___ o'clock. (Është ora pesë.)",['three','five','seven','nine'],'five','Five o\'clock = Ora pesë.'],
      ['multiple_choice',"Si thuhet 'Ora 2:15' në anglisht?",["two o'clock","half past two","quarter past two","quarter to two"],'quarter past two','Quarter past = dhe çerek (15 min).'],
      ['multiple_choice','Çfarë do të thotë "Evening"?',['Mëngjesi','Pasdita','Mbrëmja','Nata'],'Mbrëmja','Evening = Mbrëmja.'],
      ['fill_blank','I wake up in the ___. (Zgjohem në mëngjes.)',['night','evening','afternoon','morning'],'morning','Morning = Mëngjesi.'],
      ['multiple_choice','Sa minuta ka një orë?',['30','45','60','90'],'60','One hour has 60 minutes.'],
    ]
  },14);

  // ── Lesson 15: Moti ──
  addLesson({
    sq:'Moti', en:'Weather', desc:'Kushtet e motit dhe temperaturës', emoji:'⛅',
    vocab:[
      ['Sunny','Me diell','☀️',"It's sunny today.",'Sot është me diell.'],
      ['Rainy','Me shi','🌧️',"It's rainy outside.",'Jashtë është me shi.'],
      ['Cloudy','Me re','☁️',"It's cloudy today.",'Sot është me re.'],
      ['Snowy','Me borë','❄️',"It's snowy in January.",'Në Janar është me borë.'],
      ['Windy','Me erë','💨',"It's very windy.",'Ka erë shumë.'],
      ['Hot','Nxehtë','🥵',"It's hot in summer.",'Është nxehtë në verë.'],
      ['Cold','Ftohtë','🥶',"It's cold in winter.",'Është ftohtë në dimër.'],
      ['Warm','Ngrohtë','😊',"It's warm in spring.",'Është ngrohtë në pranverë.'],
      ['Storm','Stuhia','⛈️','There is a storm today.','Sot ka stuhi.'],
      ['Rainbow','Ylberi','🌈','After rain comes a rainbow.','Pas shiut vjen ylberi.'],
      ['Temperature','Temperatura','🌡️','The temperature is 20 degrees.','Temperatura është 20 gradë.'],
      ['Fog','Mjegulla','🌫️',"It's foggy in the morning.",'Ka mjegull në mëngjes.'],
    ],
    gram:["Si flasim për motin - Weather expressions","Shprehjet kryesore të motit:\n• It's + mbiemër: It's hot. It's cold. It's sunny.\n• There is + emër: There is rain. There is snow.\n• It's + -ing: It's raining. It's snowing.\n\nPyetja: What's the weather like? = Si është moti?\nPërgjigjja: It's sunny and warm. = Është me diell dhe ngrohtë.","What's the weather like? = Si është moti?\nIt's raining. = Po bie shi.\nIt's 25 degrees. = Janë 25 gradë."],
    ex:[
      ["multiple_choice","Çfarë do të thotë 'Sunny'?",['Me shi','Me re','Me diell','Me borë'],'Me diell','Sunny = Me diell.'],
      ['multiple_choice',"Si thuhet 'Është ftohtë' në anglisht?",["It's hot","It's warm","It's cold","It's windy"],"It's cold","It's cold = Është ftohtë."],
      ['multiple_choice',"Çfarë do të thotë 'Storm'?",['Ylberi','Mjegulla','Stuhi','Era'],'Stuhi','Storm = Stuhia.'],
      ['fill_blank',"It's ___ in summer. (Është nxehtë në verë.)",['cold','warm','hot','rainy'],'hot','Hot = Nxehtë.'],
      ['multiple_choice',"Si thuhet 'Me borë' në anglisht?",['Rainy','Windy','Cloudy','Snowy'],'Snowy','Snowy = Me borë.'],
      ['fill_blank',"It's ___ in winter. (Është ftohtë në dimër.)",['hot','warm','cold','sunny'],'cold','Cold = Ftohtë.'],
      ['multiple_choice',"Çfarë do të thotë 'Rainbow'?",['Mjegulla','Ylberi','Stuhi','Era'],'Ylberi','Rainbow = Ylberi.'],
      ['multiple_choice',"Si pyesim 'Si është moti?'",["What time is it?","How are you?","What's the weather like?","Where is it?"],"What's the weather like?","What's the weather like? = Si është moti?"],
    ]
  },15);

  // ── Lesson 16: Transporti ──
  addLesson({
    sq:'Transporti', en:'Transport', desc:'Mjetet e transportit', emoji:'🚗',
    vocab:[
      ['Car','Makina','🚗','I drive a car.','Drejtoj makinë.'],
      ['Bus','Autobusi','🚌','I take the bus to school.','Marr autobusin për në shkollë.'],
      ['Train','Treni','🚂','The train is fast.','Treni është i shpejtë.'],
      ['Airplane','Aeroplani','✈️','I fly by airplane.','Fluturoj me aeroplan.'],
      ['Bicycle','Bicikleta','🚲','I ride a bicycle.','Ngis biçikletë.'],
      ['Taxi','Taksia','🚕','I take a taxi.','Marr taksi.'],
      ['Boat','Varka','⛵','We travel by boat.','Udhëtojmë me varkë.'],
      ['Motorcycle','Motocikleta','🏍️','He rides a motorcycle.','Ai ngis motoçikletë.'],
      ['Walk','Eci (në këmbë)','🚶','I walk to school.','Eci në shkollë.'],
      ['Airport','Aeroporti','🛫','The airport is big.','Aeroporti është i madh.'],
      ['Station','Stacioni','🚉','The train station is near.','Stacioni i trenit është afër.'],
      ['Ticket','Bileta','🎟️','I buy a ticket.','Blej një biletë.'],
    ],
    gram:['Si udhëtojmë - by + transport','Mënyra e udhëtimit:\n• BY car = me makinë\n• BY bus = me autobus\n• BY train = me tren\n• BY airplane = me aeroplan\n• ON foot = në këmbë (jo "by foot"!)\n• ON a bicycle = me biçikletë\n\nShembuj:\nI go to work BY car. (Shkoj në punë me makinë.)\nShe travels BY train. (Ajo udhëton me tren.)','I go by bus. = Shkoj me autobus.\nShe travels by train. = Ajo udhëton me tren.\nHe walks. = Ai ec në këmbë.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Train"?',['Autobusi','Taksia','Treni','Aeroplani'],'Treni','Train = Treni.'],
      ['multiple_choice','Si thuhet "Aeroplani" në anglisht?',['Train','Bus','Boat','Airplane'],'Airplane','Airplane = Aeroplani.'],
      ['multiple_choice','Çfarë do të thotë "Bicycle"?',['Motocikleta','Makina','Bicikleta','Varka'],'Bicikleta','Bicycle = Bicikleta.'],
      ['fill_blank','I take the ___ to school. (Marr autobusin për shkollë.)',['car','train','bus','taxi'],'bus','Bus = Autobusi.'],
      ['multiple_choice','Si thuhet "udhëtoj me tren" në anglisht?',['I go by car','I travel by train','I fly by airplane','I walk'],'I travel by train','By train = me tren.'],
      ['multiple_choice','Çfarë do të thotë "Ticket"?',['Aeroporti','Stacioni','Bileta','Varka'],'Bileta','Ticket = Bileta.'],
      ['fill_blank','I go to work by ___. (Shkoj në punë me makinë.)',['bus','bike','car','train'],'car','Car = Makina.'],
      ['multiple_choice','Si thuhet "Stacioni" në anglisht?',['Airport','Ticket','Station','Street'],'Station','Station = Stacioni.'],
    ]
  },16);

  // ── Lesson 17: Profesionet ──
  addLesson({
    sq:'Profesionet', en:'Professions', desc:'Punët dhe profesionet', emoji:'👨‍⚕️',
    vocab:[
      ['Doctor','Mjeku','👨‍⚕️','The doctor helps sick people.','Mjeku ndihmon të sëmurët.'],
      ['Teacher','Mësuesi/ja','👨‍🏫','The teacher explains the lesson.','Mësuesi/ja shpjegon mësimin.'],
      ['Engineer','Inxhinieri','👨‍💻','The engineer builds bridges.','Inxhinieri ndërton ura.'],
      ['Nurse','Infermieri/ja','👩‍⚕️','The nurse takes care of patients.','Infermieri/ja kujdeset për pacientët.'],
      ['Police officer','Polici','👮','The police officer protects people.','Polici mbron njerëzit.'],
      ['Chef','Kuzhinieri','👨‍🍳','The chef cooks delicious food.','Kuzhinieri gatuon ushqim të shijshëm.'],
      ['Driver','Shoferi','🚗','The driver is careful.','Shoferi është i kujdesshëm.'],
      ['Farmer','Fermeri','👨‍🌾','The farmer grows vegetables.','Fermeri rrit perime.'],
      ['Student','Studenti/ja','🎓','The student studies hard.','Studenti/ja studion shumë.'],
      ['Lawyer','Avokati/ja','⚖️','The lawyer defends clients.','Avokati/ja mbron klientët.'],
      ['Dentist','Dentisti/ja','🦷','The dentist fixes teeth.','Dentisti/ja rregullon dhëmbët.'],
      ['Pilot','Piloti','✈️','The pilot flies the airplane.','Piloti fluturon aeroplani.'],
    ],
    gram:['I am a / She is a - Profesioni','Për të thënë profesionin:\n• I am a doctor. (Unë jam mjek.)\n• She is a teacher. (Ajo është mësuese.)\n• He is an engineer. (Ai është inxhinier.)\n\nKujdes: "a" para bashkëtingëlloreve, "an" para zanoreve:\n• a doctor, a nurse, a teacher\n• an engineer, an artist, an actor\n\nPyetja:\nWhat do you do? = Çfarë punoni?\nWhat is your job? = Cila është puna juaj?','I am a teacher. = Unë jam mësues.\nShe is a doctor. = Ajo është mjeke.\nHe is an engineer. = Ai është inxhinier.'],
    ex:[
      ['multiple_choice','Çfarë do të thotë "Doctor"?',['Mësuesi','Mjeku','Infermieri','Polici'],'Mjeku','Doctor = Mjeku.'],
      ['multiple_choice','Si thuhet "Kuzhinieri" në anglisht?',['Driver','Farmer','Chef','Student'],'Chef','Chef = Kuzhinieri.'],
      ['multiple_choice','Çfarë do të thotë "Lawyer"?',['Mjeku','Infermieri','Avokati','Piloti'],'Avokati','Lawyer = Avokati/ja.'],
      ['fill_blank','I am a ___. (Unë jam mësues.)',['doctor','teacher','nurse','pilot'],'teacher','Teacher = Mësuesi/ja.'],
      ['multiple_choice','Si thuhet "Fermeri" në anglisht?',['Driver','Police','Chef','Farmer'],'Farmer','Farmer = Fermeri.'],
      ['fill_blank','She is an ___. (Ajo është inxhiniere.)',['doctor','teacher','engineer','nurse'],'engineer','Engineer = Inxhinieri. Shënim: "an" para zanoreve.'],
      ['multiple_choice','Çfarë do të thotë "Pilot"?',['Shoferi','Polici','Piloti','Dentisti'],'Piloti','Pilot = Piloti.'],
      ['multiple_choice','Si pyesim "Çfarë punoni?" në anglisht?',['Where do you live?','How old are you?','What do you do?','Where are you from?'],'What do you do?','What do you do? = Çfarë punoni?'],
    ]
  },17);

  // ── Lesson 18: Vendndodhja ──
  addLesson({
    sq:'Vendndodhja', en:'Locations & Directions', desc:'Ku ndodhen gjërat dhe si të orientohesh', emoji:'📍',
    vocab:[
      ['Left','Majtas','⬅️','Turn left here.','Kthehu majtas këtu.'],
      ['Right','Djathtas','➡️','Go right at the corner.','Shko djathtas në qoshe.'],
      ['Straight','Drejt','⬆️','Go straight ahead.','Shko drejt.'],
      ['Near / Close','Afër','📍','The school is near.','Shkolla është afër.'],
      ['Far','Larg','🗺️','The airport is far.','Aeroporti është larg.'],
      ['School','Shkolla','🏫','The school is on this street.','Shkolla është në këtë rrugë.'],
      ['Hospital','Spitali','🏥','The hospital is near the park.','Spitali është pranë parkut.'],
      ['Market','Tregu','🏪','The market is open.','Tregu është i hapur.'],
      ['Park','Parku','🌳','Children play in the park.','Fëmijët luajnë në park.'],
      ['Street','Rruga','🛣️','I live on Main Street.','Jetoj në Rrugën Kryesore.'],
      ['Where is...?','Ku ndodhet...?','❓','Where is the hospital?','Ku ndodhet spitali?'],
      ['Next to','Pranë','📌','The bank is next to the school.','Banka është pranë shkollës.'],
    ],
    gram:['Parafjalët e vendit','Parafjalët kryesore:\n• IN - brenda: in the room, in the city\n• ON - mbi sipërfaqe: on the table, on the street\n• AT - tek një pikë: at school, at home, at the hospital\n• NEAR - afër: near the park\n• NEXT TO - pranë: next to the bank\n• BETWEEN - mes: between the school and the park\n\nPyetja për vendndodhjen:\nWhere is the...? = Ku ndodhet...?','The school is on Main Street.\nThe park is near the hospital.\nI am at home.'],
    ex:[
      ['multiple_choice',"Si thuhet 'Ku ndodhet...?' në anglisht?",['What is...?','Who is...?','Where is...?','How is...?'],'Where is...?','Where is? = Ku ndodhet?'],
      ['multiple_choice',"Çfarë do të thotë 'Left'?",['Djathtas','Drejt','Larg','Majtas'],'Majtas','Left = Majtas.'],
      ['multiple_choice',"Çfarë do të thotë 'Near'?",['Larg','Djathtas','Afër','Pranë'],'Afër','Near = Afër.'],
      ['fill_blank','Go ___ at the corner. (Shko djathtas në qoshe.)',['left','straight','right','near'],'right','Right = Djathtas.'],
      ['multiple_choice',"Si thuhet 'Spitali' në anglisht?",['School','Market','Park','Hospital'],'Hospital','Hospital = Spitali.'],
      ['fill_blank','The school is ___ the park. (Shkolla është pranë parkut.)',['far','next to','between','on'],'next to','Next to = Pranë.'],
      ['multiple_choice',"Çfarë do të thotë 'Street'?",['Parku','Tregu','Rruga','Spitali'],'Rruga','Street = Rruga.'],
      ['multiple_choice',"Si thuhet 'Shko drejt' në anglisht?",['Turn left','Turn right','Go straight','Come back'],'Go straight','Go straight = Shko drejt.'],
    ]
  },18);

  // ── Lesson 19: Folje Bazë ──
  addLesson({
    sq:'Folje Bazë', en:'Basic Verbs', desc:'Foljet më të rëndësishme në anglisht', emoji:'🏃',
    vocab:[
      ['Eat','Ha','🍽️','I eat lunch at noon.','Ha drekë në mesditë.'],
      ['Drink','Pi','💧','I drink water.','Pi ujë.'],
      ['Sleep','Fle','😴','I sleep 8 hours.','Fle 8 orë.'],
      ['Walk','Ec / Eci','🚶','I walk to school.','Eci në shkollë.'],
      ['Run','Vrap','🏃','He runs every morning.','Ai vrapon çdo mëngjes.'],
      ['Work','Punoj','💼','She works in an office.','Ajo punon në zyrë.'],
      ['Read','Lexoj','📚','I read books.','Lexoj libra.'],
      ['Write','Shkruaj','✍️','He writes a letter.','Ai shkruan një letër.'],
      ['Speak / Talk','Flas','🗣️','I speak English.','Flas anglisht.'],
      ['See / Watch','Shoh','👁️','I watch TV.','Shoh TV.'],
      ['Go','Shkoj','🚶','I go to school.','Shkoj në shkollë.'],
      ['Come','Vij','🏠','Come here!','Eja këtu!'],
      ['Listen','Dëgjoj','👂','Listen carefully.','Dëgjo me kujdes.'],
      ['Understand','Kuptoj','💡','I understand.','Kuptoj.'],
    ],
    gram:['Simple Present - Koha e Tashme e Thjeshtë','Folja në të tashmen:\n• I eat (Unë ha)\n• You eat (Ti ha)\n• He/She eats (Ai/Ajo ha) → shton -s ose -es\n• We eat (Ne hamë)\n• They eat (Ata hanë)\n\nMohohet me DO NOT (don\'t) / DOES NOT (doesn\'t):\n• I don\'t eat meat. (Nuk ha mish.)\n• She doesn\'t drink coffee. (Ajo nuk pi kafe.)\n\nPyetja me DO / DOES:\n• Do you eat meat? (Ha mish?)\n• Does she drink coffee? (Pi ajo kafe?)','I eat breakfast. = Ha mëngjes.\nShe drinks coffee. = Ajo pi kafe.\nDo you speak English? = Flet anglisht?'],
    ex:[
      ['multiple_choice',"Çfarë do të thotë 'Read'?",['Shkruaj','Lexoj','Flas','Dëgjoj'],'Lexoj','Read = Lexoj.'],
      ['multiple_choice',"Si thuhet 'Fle' në anglisht?",['Work','Walk','Sleep','Run'],'Sleep','Sleep = Fle.'],
      ['multiple_choice',"Çfarë do të thotë 'Speak'?",['Dëgjoj','Kuptoj','Shoh','Flas'],'Flas','Speak = Flas.'],
      ['fill_blank','I ___ to school. (Shkoj në shkollë.)',['come','run','go','walk'],'go','Go = Shkoj.'],
      ['multiple_choice',"Si thuhet 'Shkruaj' në anglisht?",['Read','Listen','Write','Understand'],'Write','Write = Shkruaj.'],
      ['fill_blank','She ___ in an office. (Ajo punon në zyrë.)',['eats','runs','works','sleeps'],'works','Works = Punon (she/he/it + s).'],
      ['multiple_choice',"Çfarë do të thotë 'Listen'?",['Shoh','Flas','Kuptoj','Dëgjoj'],'Dëgjoj','Listen = Dëgjoj.'],
      ['multiple_choice',"Si thuhet 'Ha mëngjes' në anglisht?",['I drink breakfast','I eat breakfast','I sleep breakfast','I work breakfast'],'I eat breakfast','Eat = Ha, Breakfast = Mëngjesi.'],
    ]
  },19);

  // ── Lesson 20: Fjali të Para ──
  addLesson({
    sq:'Fjali të Para', en:'First Sentences', desc:'Fjali të dobishme për komunikim të parë', emoji:'💬',
    vocab:[
      ['I want...','Dua...','🙏','I want a coffee.','Dua një kafe.'],
      ['I need...','Më duhet...','❗','I need help.','Më duhet ndihmë.'],
      ['I like...','Më pëlqen...','❤️','I like music.','Më pëlqen muzika.'],
      ["I don't like...",'Nuk më pëlqen...','💔',"I don't like rain.",'Nuk më pëlqen shiu.'],
      ['Can you help me?','Mund të më ndihmoni?','🆘','Can you help me, please?','Mund të më ndihmoni, ju lutem?'],
      ['Where is...?','Ku ndodhet...?','❓','Where is the bathroom?','Ku ndodhet banja?'],
      ['How much is...?','Sa kushton...?','💰','How much is this?','Sa kushton kjo?'],
      ['I understand','Kuptoj','✅','I understand, thank you.','Kuptoj, faleminderit.'],
      ["I don't understand",'Nuk kuptoj','❌',"I don't understand, please repeat.",'Nuk kuptoj, ju lutem përsëritni.'],
      ['Can you repeat?','Mund të përsërisni?','🔄','Can you repeat that, please?','Mund të përsërisni, ju lutem?'],
      ['Slowly please','Ngadalë ju lutem','🐢','Speak slowly, please.','Flisni ngadalë, ju lutem.'],
      ['What does ... mean?','Çfarë do të thotë...?','💭','What does "apple" mean?','Çfarë do të thotë "apple"?'],
    ],
    gram:['Fjali të dobishme për fillestarët','Këto fraza janë thelbësore:\n\n📌 Kur nuk kupton:\n"I don\'t understand." - Nuk kuptoj.\n"Can you repeat?" - Mund të përsërisni?\n"Speak slowly, please." - Flisni ngadalë, ju lutem.\n\n📌 Kur kërkon diçka:\n"I want..." - Dua...\n"I need..." - Më duhet...\n"Can you help me?" - Mund të ndihmoni?\n\n📌 Kur pyet:\n"Where is...?" - Ku ndodhet...?\n"How much is...?" - Sa kushton...?','Can you help me? = Mund të ndihmoni?\nHow much is this? = Sa kushton kjo?\nI don\'t understand. = Nuk kuptoj.'],
    ex:[
      ['multiple_choice',"Si thuhet 'Dua...' në anglisht?",['I need...','I like...','I want...','I have...'],'I want...','I want = Dua.'],
      ['multiple_choice',"Çfarë do të thotë 'Can you help me?'",['Ku ndodhet...?','Sa kushton?','Kuptoj','Mund të më ndihmoni?'],'Mund të më ndihmoni?','Can you help me? = Mund të ndihmoni?'],
      ['multiple_choice',"Si thuhet 'Nuk kuptoj' në anglisht?",["I understand","I don't like","I don't understand","I don't want"],"I don't understand","I don't understand = Nuk kuptoj."],
      ['fill_blank','___ is the bathroom? (Ku ndodhet banja?)',['How much','Where','What','Who'],'Where','Where = Ku.'],
      ['multiple_choice',"Çfarë do të thotë 'How much is this?'",['Ku ndodhet kjo?','Çfarë është kjo?','Sa kushton kjo?','Kush është kjo?'],'Sa kushton kjo?','How much = Sa kushton.'],
      ['fill_blank','I ___ music. (Më pëlqen muzika.)',['want','need','like','understand'],'like','I like = Më pëlqen.'],
      ['multiple_choice',"Si thuhet 'Mund të përsërisni?' në anglisht?",['Can you help me?','Can you repeat?','Can you speak?','Can you go?'],'Can you repeat?','Can you repeat? = Mund të përsërisni?'],
      ['multiple_choice',"Çfarë do të thotë 'I need help'?",['Dua ndihmë','Më duhet ndihmë','Kam ndihmë','Jap ndihmë'],'Më duhet ndihmë','I need = Më duhet.'],
    ]
  },20);

  // Create admin user
  const adminHash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT OR IGNORE INTO admin_users (username, password_hash) VALUES (?, ?)').run('admin', adminHash);

  console.log('✅ Database seeded with 20 A1 English lessons!');
}

seedData();

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

function adminMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    req.user = decoded;
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// ─── AUTH ROUTES ──────────────────────────────────────────────────────────────
app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Të gjitha fushat janë të detyrueshme' });
  if (password.length < 6) return res.status(400).json({ error: 'Fjalëkalimi duhet të ketë të paktën 6 karaktere' });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const r = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(name, email, hash);
    db.prepare('INSERT INTO user_stats (user_id) VALUES (?)').run(r.lastInsertRowid);
    const token = jwt.sign({ id: r.lastInsertRowid, name, email, role: 'user' }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { id: r.lastInsertRowid, name, email, role: 'user' } });
  } catch (e) {
    if (e.message.includes('UNIQUE')) return res.status(400).json({ error: 'Ky email është i regjistruar tashmë' });
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Email ose fjalëkalim i gabuar' });
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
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
  const user = db.prepare('SELECT id, name, email, role, avatar, created_at FROM users WHERE id = ?').get(req.user.id);
  const stats = db.prepare('SELECT * FROM user_stats WHERE user_id = ?').get(req.user.id);
  res.json({ ...user, stats });
});

// ─── LANGUAGES ────────────────────────────────────────────────────────────────
app.get('/api/languages', (req, res) => {
  const langs = db.prepare('SELECT * FROM languages WHERE active = 1 ORDER BY sort_order').all();
  res.json(langs);
});

// ─── LEVELS ───────────────────────────────────────────────────────────────────
app.get('/api/languages/:id/levels', (req, res) => {
  const levels = db.prepare('SELECT * FROM levels WHERE language_id = ? ORDER BY sort_order').all(req.params.id);
  res.json(levels);
});

// ─── LESSONS ─────────────────────────────────────────────────────────────────
app.get('/api/levels/:id/lessons', (req, res) => {
  const lessons = db.prepare('SELECT * FROM lessons WHERE level_id = ? ORDER BY sort_order').all(req.params.id);
  res.json(lessons);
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
  const existing = db.prepare('SELECT * FROM user_progress WHERE user_id = ? AND lesson_id = ?').get(uid, lesson_id);
  if (existing) {
    db.prepare('UPDATE user_progress SET completed=1, score=MAX(score,?), xp_earned=MAX(xp_earned,?), attempts=attempts+1, completed_at=CURRENT_TIMESTAMP WHERE user_id=? AND lesson_id=?')
      .run(score, xp_earned, uid, lesson_id);
    if (!existing.completed) {
      db.prepare('UPDATE user_stats SET total_xp=total_xp+?, lessons_completed=lessons_completed+1, last_activity=date("now") WHERE user_id=?').run(xp_earned, uid);
    }
  } else {
    db.prepare('INSERT INTO user_progress (user_id, lesson_id, completed, score, xp_earned, attempts, completed_at) VALUES (?,?,1,?,?,1,CURRENT_TIMESTAMP)').run(uid, lesson_id, score, xp_earned);
    db.prepare('UPDATE user_stats SET total_xp=total_xp+?, lessons_completed=lessons_completed+1, last_activity=date("now") WHERE user_id=?').run(xp_earned, uid);
  }
  const stats = db.prepare('SELECT * FROM user_stats WHERE user_id = ?').get(uid);
  res.json({ success: true, stats });
});

app.get('/api/progress/user', authMiddleware, (req, res) => {
  const progress = db.prepare('SELECT * FROM user_progress WHERE user_id = ?').all(req.user.id);
  const stats = db.prepare('SELECT * FROM user_stats WHERE user_id = ?').get(req.user.id);
  res.json({ progress, stats });
});

// ─── ADMIN ROUTES ─────────────────────────────────────────────────────────────
app.get('/api/admin/stats', adminMiddleware, (req, res) => {
  const users = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const lessons = db.prepare('SELECT COUNT(*) as c FROM lessons').get().c;
  const completions = db.prepare('SELECT COUNT(*) as c FROM user_progress WHERE completed=1').get().c;
  const langs = db.prepare('SELECT COUNT(*) as c FROM languages').get().c;
  res.json({ users, lessons, completions, langs });
});

app.get('/api/admin/languages', adminMiddleware, (req, res) => {
  res.json(db.prepare('SELECT * FROM languages ORDER BY sort_order').all());
});

app.post('/api/admin/languages', adminMiddleware, (req, res) => {
  const { name, code, flag, description } = req.body;
  const r = db.prepare('INSERT INTO languages (name,code,flag,description) VALUES (?,?,?,?)').run(name, code, flag, description);
  // Create default levels for new language
  const defaultLevels = [
    {code:'A1',name:'Fillestar',description:'Bazat',color:'#22c55e',order:1},
    {code:'A2',name:'Fillestar i Avancuar',description:'Zgjerimi',color:'#3b82f6',order:2},
    {code:'B1',name:'Mesatar',description:'Komunikim',color:'#8b5cf6',order:3},
    {code:'B2',name:'Mesatar i Avancuar',description:'Rrjedhshmëri',color:'#f59e0b',order:4},
    {code:'C1',name:'i Avancuar',description:'Njohuri',color:'#ef4444',order:5},
    {code:'C2',name:'Ekspert',description:'Zotërim',color:'#ec4899',order:6},
  ];
  const ins = db.prepare('INSERT INTO levels (language_id,code,name,description,color,sort_order) VALUES (?,?,?,?,?,?)');
  for (const l of defaultLevels) ins.run(r.lastInsertRowid, l.code, l.name, l.description, l.color, l.order);
  res.json({ id: r.lastInsertRowid });
});

app.get('/api/admin/levels/:langId', adminMiddleware, (req, res) => {
  res.json(db.prepare('SELECT * FROM levels WHERE language_id=? ORDER BY sort_order').all(req.params.langId));
});

app.get('/api/admin/lessons/:levelId', adminMiddleware, (req, res) => {
  res.json(db.prepare('SELECT * FROM lessons WHERE level_id=? ORDER BY sort_order').all(req.params.levelId));
});

app.post('/api/admin/lessons', adminMiddleware, (req, res) => {
  const { level_id, title_sq, title_en, description, emoji, xp_reward } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM lessons WHERE level_id=?').get(level_id).m || 0;
  const r = db.prepare('INSERT INTO lessons (level_id,title_sq,title_en,description,emoji,sort_order,xp_reward) VALUES (?,?,?,?,?,?,?)').run(level_id, title_sq, title_en, description, emoji||'📚', maxOrder+1, xp_reward||25);
  res.json({ id: r.lastInsertRowid });
});

app.put('/api/admin/lessons/:id', adminMiddleware, (req, res) => {
  const { title_sq, title_en, description, emoji, xp_reward } = req.body;
  db.prepare('UPDATE lessons SET title_sq=?,title_en=?,description=?,emoji=?,xp_reward=? WHERE id=?').run(title_sq, title_en, description, emoji, xp_reward, req.params.id);
  res.json({ success: true });
});

app.delete('/api/admin/lessons/:id', adminMiddleware, (req, res) => {
  db.prepare('DELETE FROM exercises WHERE lesson_id=?').run(req.params.id);
  db.prepare('DELETE FROM vocabulary WHERE lesson_id=?').run(req.params.id);
  db.prepare('DELETE FROM grammar_notes WHERE lesson_id=?').run(req.params.id);
  db.prepare('DELETE FROM lessons WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

app.get('/api/admin/vocabulary/:lessonId', adminMiddleware, (req, res) => {
  res.json(db.prepare('SELECT * FROM vocabulary WHERE lesson_id=? ORDER BY sort_order').all(req.params.lessonId));
});

app.post('/api/admin/vocabulary', adminMiddleware, (req, res) => {
  const { lesson_id, word, translation, emoji, example, example_translation } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM vocabulary WHERE lesson_id=?').get(lesson_id).m || 0;
  const r = db.prepare('INSERT INTO vocabulary (lesson_id,word,translation,emoji,example,example_translation,sort_order) VALUES (?,?,?,?,?,?,?)').run(lesson_id, word, translation, emoji||'📝', example||'', example_translation||'', maxOrder+1);
  res.json({ id: r.lastInsertRowid });
});

app.put('/api/admin/vocabulary/:id', adminMiddleware, (req, res) => {
  const { word, translation, emoji, example, example_translation } = req.body;
  db.prepare('UPDATE vocabulary SET word=?,translation=?,emoji=?,example=?,example_translation=? WHERE id=?').run(word, translation, emoji, example, example_translation, req.params.id);
  res.json({ success: true });
});

app.delete('/api/admin/vocabulary/:id', adminMiddleware, (req, res) => {
  db.prepare('DELETE FROM vocabulary WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

app.get('/api/admin/exercises/:lessonId', adminMiddleware, (req, res) => {
  const exs = db.prepare('SELECT * FROM exercises WHERE lesson_id=? ORDER BY sort_order').all(req.params.lessonId);
  exs.forEach(e => { try { e.options = JSON.parse(e.options); } catch { e.options = []; } });
  res.json(exs);
});

app.post('/api/admin/exercises', adminMiddleware, (req, res) => {
  const { lesson_id, type, question, options, correct_answer, explanation } = req.body;
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM exercises WHERE lesson_id=?').get(lesson_id).m || 0;
  const r = db.prepare('INSERT INTO exercises (lesson_id,type,question,options,correct_answer,explanation,sort_order) VALUES (?,?,?,?,?,?,?)').run(lesson_id, type, question, JSON.stringify(options||[]), correct_answer, explanation||'', maxOrder+1);
  res.json({ id: r.lastInsertRowid });
});

app.delete('/api/admin/exercises/:id', adminMiddleware, (req, res) => {
  db.prepare('DELETE FROM exercises WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

app.get('/api/admin/users', adminMiddleware, (req, res) => {
  const users = db.prepare('SELECT u.id, u.name, u.email, u.role, u.created_at, s.total_xp, s.lessons_completed FROM users u LEFT JOIN user_stats s ON s.user_id=u.id ORDER BY u.created_at DESC').all();
  res.json(users);
});

// Serve SPA
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`🚀 Gjuha running on port ${PORT}`));
