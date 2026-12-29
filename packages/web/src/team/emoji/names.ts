/** The usual emoji in plain groups, each with English words and Russian ones for the search; a line is `emoji words|слова`. */
export interface Emoji {
  emoji: string;
  words: string;
}

const list = (text: string): Emoji[] =>
  text
    .trim()
    .split("\n")
    .map((line) => {
      const at = line.indexOf(" ");
      return { emoji: line.slice(0, at), words: line.slice(at + 1).replace("|", " ").toLowerCase() };
    });

export const EMOJI_GROUPS: readonly { title: string; items: readonly Emoji[] }[] = [
  {
    title: "Work",
    items: list(`
🚀 rocket launch release|ракета запуск релиз
📦 box package parcel|коробка пакет посылка
🛠️ tools repair fix|инструменты ремонт
🔧 wrench settings|ключ настройка
🔨 hammer build|молоток сборка
🪛 screwdriver|отвертка
⚙️ gear settings engine config|шестеренка настройки двигатель конфигурация
🧰 toolbox|ящик инструментов
🧱 brick blocks|кирпич блоки
🏗️ construction crane building|стройка кран
📝 memo note write text|заметка записка текст текст
📄 page document file paper|страница документ файл бумага
📑 tabs bookmarks|закладки
📚 books library docs education study|книги библиотека документация учеба знания
📖 open book read|открытая книга чтение
📓 notebook|блокнот тетрадь
📒 ledger|гроссбух учет
📕 red book|красная книга
📎 paperclip attach|скрепка вложение
📌 pushpin pin|кнопка закрепить
📍 location pin map|метка место
✏️ pencil edit|карандаш правка
🖊️ pen|ручка
🖌️ paintbrush|кисть
📐 triangle ruler|угольник
📏 ruler measure|линейка
✂️ scissors cut|ножницы
🗂️ dividers folders|разделители папки
📁 folder|папка
🗃️ card file box|картотека
🗄️ cabinet archive|шкаф архив
📋 clipboard list|планшет список
📅 calendar date schedule plan|календарь дата расписание план
📆 tear off calendar|отрывной календарь
📈 chart up growth|график рост
📉 chart down|график падение
📊 bar chart statistics|диаграмма статистика
💼 briefcase business|портфель бизнес
🧾 receipt invoice|чек счет
💰 money bag finance|мешок денег деньги финансы
💳 credit card payment|карта оплата
💵 dollar banknote money cash|доллар купюра деньги наличные
🪙 coin|монета
💎 gem diamond|алмаз бриллиант
⚖️ scales law|весы право
🔒 lock private security closed|замок защита пароль
🔓 unlock open|открытый замок
🔑 key access|ключ доступ
🛡️ shield security guard|щит безопасность охрана
🔍 magnifier search find research|лупа поиск исследование
🔎 magnifier right|поиск
🔔 bell notify|колокол уведомление
📣 megaphone announce marketing ads promo|мегафон объявление реклама
📢 loudspeaker|громкоговоритель
✉️ envelope mail email post|конверт письмо почта почтовый
📬 mailbox post inbox|почтовый ящик почта входящие
📞 phone call telephone|трубка звонок телефон
💬 speech chat message talk|сообщение чат беседа
🗣️ speaking talk|разговор голос
🤝 handshake deal partners|рукопожатие сделка партнеры
🎯 target goal dart|цель мишень
🏁 finish flag|финиш флаг
🚩 red flag|красный флажок
⛳ flag hole|флажок лунка
🏆 trophy win success|кубок победа успех
🥇 gold medal first|золото первое место
🎖️ medal award|медаль награда
⏱️ stopwatch speed|секундомер скорость
⏳ hourglass wait|песочные часы ожидание
⏰ alarm clock time|будильник время
🧭 compass direction|компас направление
🗺️ map roadmap|карта план
🧩 puzzle piece plugin|пазл деталь плагин
🎨 palette design art|палитра дизайн искусство
🎬 clapper video film|хлопушка видео кино
🎥 camera movie|камера
📷 photo camera picture image|фотоаппарат фото картинка снимок
🎙️ studio microphone podcast|микрофон подкаст
🎧 headphones audio|наушники звук
🎵 music note song|нота музыка песня
🎹 piano keys|пианино клавиши
🎸 guitar|гитара
🎮 game controller games play|джойстик игра игры играть
🎲 dice games|кости кубик игра
♟️ chess pawn strategy|шахматы стратегия
🎁 gift present|подарок
🎉 party celebrate celebration|праздник хлопушка праздновать
🛒 cart shop store market|тележка магазин покупка
🛍️ shopping bags|покупки пакеты
🏷️ label tag price|бирка ярлык цена
🧺 basket|корзина
🏪 shop store market|магазин лавка
🛏️ bed sleep hotel|кровать спальня отель
🛋️ sofa furniture|диван мебель
🪑 chair seat|стул кресло
🚪 door|дверь
🪟 window|окно
👕 shirt clothes|футболка одежда
👟 shoe sneaker sport|кроссовок обувь
🎒 backpack bag|рюкзак сумка
👑 crown king|корона король
💍 ring wedding|кольцо свадьба
☂️ umbrella|зонт
🕯️ candle|свеча
🧸 toy bear|игрушка
⚽ football soccer ball sport|футбол мяч спорт
🏀 basketball ball|баскетбол мяч
🎾 tennis|теннис
🏋️ gym weight training|спортзал штанга тренировка
🏃 run running|бег бегун
🏊 swim swimming pool|плавание бассейн
🚴 cycling bike|велоспорт
🧘 yoga meditation|йога медитация
🗳️ vote ballot election|голосование выборы
📰 newspaper news|газета новости
✍️ writing hand sign|подпись писать
🎓 graduation university education|выпускник университет образование
🪪 id card passport|паспорт удостоверение
🌡️ thermometer temperature|градусник температура
⚔️ swords fight|мечи бой
🪚 saw wood|пила
🪜 ladder stairs|лестница
`),
  },
  {
    title: "Tech",
    items: list(`
💻 laptop computer code dev|ноутбук компьютер код разработка
🖥️ desktop monitor|монитор компьютер
⌨️ keyboard|клавиатура
🖱️ mouse|мышь
🖨️ printer|принтер
📱 mobile phone app ios android|телефон мобильный приложение смартфон
⌚ watch|часы
📺 television screen|телевизор экран
📡 satellite antenna signal|антенна сигнал
🛰️ satellite|спутник
🔌 plug power|вилка питание
🔋 battery|батарея аккумулятор
💡 bulb idea light think|лампочка идея свет мысли
🔦 flashlight|фонарь
💾 floppy save|дискета сохранить
💿 disc cd|диск
📀 dvd disc|двд диск
🗜️ clamp compress|тиски сжатие
🧲 magnet|магнит
🔗 link chain|ссылка цепь
⛓️ chains|цепи
🧪 test tube experiment|пробирка опыт тест
🔬 microscope research|микроскоп исследование
🔭 telescope vision|телескоп обзор
🧬 dna genetics|днк генетика
🧫 petri dish|чашка петри
⚗️ alembic chemistry|реторта химия
🧮 abacus count|счеты
🤖 robot bot agent ai|робот бот агент ии
👾 alien game bug|пришелец игра
🐛 bug defect insect|баг жук ошибка насекомое
🕸️ web net|паутина сеть
🌐 globe web internet site|глобус веб интернет сайт
☁️ cloud server|облако сервер
⚡ lightning fast|молния быстро
🔥 fire hot urgent|огонь горячее срочно пожар
❄️ snowflake freeze snow|снежинка заморозка снег
♻️ recycle refactor|переработка рефакторинг
🧹 broom cleanup|метла уборка
🧼 soap clean|мыло чистка
🪣 bucket|ведро
🧯 extinguisher|огнетушитель
🚨 alert siren incident|сирена тревога инцидент
🩹 bandage hotfix|пластырь хотфикс
💊 pill medicine|таблетка лекарство
💉 syringe|шприц
🩺 stethoscope health|стетоскоп здоровье
🪫 low battery|разряд
📟 pager|пейджер
🕹️ joystick|джойстик
🧠 brain ai thinking|мозг ии мысли
🔮 crystal ball forecast|шар прогноз
🪄 magic wand|волшебная палочка
🧿 eye amulet|оберег
`),
  },
  {
    title: "Nature and animals",
    items: list(`
🌱 seedling grow new|росток рост новое
🌿 herb leaves|трава листья
🍀 clover luck|клевер удача
🌳 tree wood forest|дерево деревья лес
🌲 pine evergreen|ель сосна
🌴 palm|пальма
🌵 cactus|кактус
🌾 wheat grain|колос зерно
🍁 maple leaf|клен лист
🍄 mushroom|гриб
🌸 blossom sakura|цветок сакура
🌻 sunflower|подсолнух
🌷 tulip|тюльпан
🌹 rose|роза
🌞 sun face|солнце лицо
☀️ sun|солнце
🌙 moon night|луна ночь
⭐ star favorite|звезда избранное
🌟 glowing star|сияющая звезда
✨ sparkles new|искры блеск
🌈 rainbow|радуга
🌧️ rain|дождь
⛈️ storm|гроза
🌊 wave sea water ocean|волна море вода океан
💧 drop water|капля вода
🌍 earth europe africa world|земля мир планета
🌎 earth americas|земля америка
🌏 earth asia|земля азия
🪐 planet saturn|планета сатурн
☄️ comet|комета
🌋 volcano|вулкан
⛰️ mountain|гора
🏔️ snow mountain|снежная гора
🐶 dog puppy|собака щенок
🐱 cat kitten|кот кошка котик котенок киса
🦊 fox|лиса
🐻 bear|медведь
🐼 panda|панда
🐨 koala|коала
🐯 tiger|тигр
🦁 lion|лев
🐮 cow|корова
🐷 pig|свинья
🐸 frog|лягушка
🐵 monkey|обезьяна
🐔 chicken|курица
🐧 penguin linux|пингвин линукс
🐦 bird|птица
🦅 eagle|орел
🦉 owl wise|сова мудрость
🦆 duck|утка
🐝 bee|пчела
🦋 butterfly|бабочка
🐞 ladybug|божья коровка
🐜 ant|муравей
🕷️ spider|паук
🐢 turtle slow|черепаха медленно
🐍 snake python|змея питон
🦖 dinosaur|динозавр
🐙 octopus|осьминог
🦑 squid|кальмар
🐬 dolphin|дельфин
🐳 whale docker|кит докер
🦈 shark|акула
🐠 fish tropical|рыбка рыба
🐎 horse|лошадь конь
🦄 unicorn|единорог
🐘 elephant database|слон база
🦒 giraffe|жираф
🦔 hedgehog|еж
🐇 rabbit|кролик заяц
🐿️ squirrel|белка
🦫 beaver|бобр
🐺 wolf|волк
🦌 deer|олень
🐉 dragon|дракон
🦀 crab rust|краб раст
🦞 lobster|омар
🐌 snail|улитка
🌺 flower|цветы цветок
🪨 rock stone|камень
🪵 wood log|дрова бревно
🏜️ desert sand|пустыня песок
`),
  },
  {
    title: "Food",
    items: list(`
🍎 apple fruit|яблоко фрукт
🍐 pear|груша
🍊 orange|апельсин
🍋 lemon|лимон
🍌 banana|банан
🍉 watermelon|арбуз
🍇 grapes|виноград
🍓 strawberry|клубника
🍒 cherries|вишня
🍑 peach|персик
🥝 kiwi|киви
🥑 avocado|авокадо
🥕 carrot|морковь
🌽 corn|кукуруза
🌶️ pepper chili|перец
🍅 tomato|помидор
🥐 croissant|круассан
🍞 bread food|хлеб еда
🧀 cheese|сыр
🍳 egg cooking|яичница готовка
🍔 burger|бургер
🍕 pizza|пицца
🌭 hot dog|хотдог
🌮 taco|тако
🍜 noodles ramen|лапша рамен
🍣 sushi|суши
🍚 rice|рис
🍰 cake slice|торт пирожное
🎂 birthday cake|торт день рождения
🍪 cookie|печенье
🍫 chocolate|шоколад
🍩 donut|пончик
🍦 ice cream|мороженое
☕ coffee cafe drink|кофе кафе напиток
🍵 tea|чай
🥤 drink cup|напиток стакан
🍺 beer|пиво
🍷 wine|вино
🥂 toast celebrate|бокалы тост
🍽️ plate dinner food restaurant|тарелка ужин еда ресторан кухня
🥛 milk|молоко
🥚 egg|яйцо
🥗 salad|салат
🍲 soup stew|суп
🥩 meat steak|мясо
🍗 chicken leg meat|курица мясо
🥔 potato|картошка картофель
🥒 cucumber|огурец
🍬 candy sweet|конфета сладости
🧁 cupcake|кекс
🧃 juice|сок
🧊 ice cube|лед
`),
  },
  {
    title: "Places and travel",
    items: list(`
🏠 house home main|дом домой главная
🏡 house garden|дом сад
🏢 office building|офис здание
🏭 factory|завод фабрика
🏥 hospital clinic doctor|больница клиника врач
🏦 bank|банк
🏫 school study|школа учеба
🏛️ classical building|музей колонны
⛪ church|церковь
🏰 castle|замок
🗼 tower|башня
🏟️ stadium|стадион
🏖️ beach|пляж
🏕️ camping|кемпинг
🏝️ island|остров
🌉 bridge night|мост
🚗 car automobile|машина авто автомобиль тачка
🚕 taxi|такси
🚌 bus|автобус
🚚 truck delivery|грузовик доставка
🚜 tractor|трактор
🏎️ race car speed|гоночная машина
🚲 bicycle|велосипед
🛵 scooter|скутер
🚂 train locomotive|поезд паровоз
🚆 train|поезд
🚇 metro|метро
✈️ airplane flight plane|самолет полет самолет
🛫 takeoff departure|взлет отправление
🚁 helicopter|вертолет
⛵ sailboat boat|парусник лодка яхта
🚢 ship cargo boat|корабль груз судно лодка
⚓ anchor|якорь
🛸 ufo|нло
🧳 luggage travel|чемодан поездка
🎢 roller coaster|горки
⛺ tent|палатка
🛥️ motorboat boat|катер лодка
🛶 canoe boat|каноэ лодка
🚤 speedboat boat|катер лодка
⛽ fuel gas station|топливо бензин заправка
🚦 traffic light|светофор
🅿️ parking|парковка
🏨 hotel|отель гостиница
🌆 city town|город
🛣️ road highway|дорога шоссе
`),
  },
  {
    title: "People and faces",
    items: list(`
😀 smile grin happy|улыбка радость
😄 laugh|смех
😂 tears of joy|слезы смех
🙂 slight smile|легкая улыбка
😉 wink|подмигивание
😍 heart eyes love|любовь восторг
🤩 star struck|восхищение
😎 cool sunglasses|крутой очки
🤓 nerd|ботаник
🧐 monocle inspect|монокль проверка
🤔 thinking|раздумье
🤨 raised eyebrow|сомнение
😐 neutral|нейтрально
😴 sleeping|сон спит
🤯 mind blown|взрыв мозга
😱 scream|крик ужас
😭 cry|плач
😡 angry|злость
🥳 party face|праздничное лицо
👻 ghost|привидение
💀 skull|череп
👽 alien|инопланетянин
🎃 pumpkin|тыква
💩 poop|какашка
👋 wave hand hello|привет рука
👍 thumbs up yes|палец вверх да
👎 thumbs down no|палец вниз нет
👌 ok|окей
✌️ victory peace|победа мир
🤞 crossed fingers|скрещенные пальцы
👏 clap|аплодисменты
🙌 raise hands|руки вверх
🙏 pray thanks|спасибо пожалуйста
💪 muscle strong|сила бицепс
👀 eyes look|глаза смотрю
🧑‍💻 developer programmer|программист разработчик
🧑‍🔧 mechanic|механик
🧑‍🔬 scientist|ученый
🧑‍🎨 artist|художник
🧑‍🚀 astronaut|космонавт
🧑‍🏫 teacher school|учитель школа учитель урок
🕵️ detective investigate|сыщик расследование
👷 worker builder|строитель рабочий
🥷 ninja|ниндзя
🧙 wizard|маг волшебник
🧑‍⚕️ doctor medic|врач доктор медик
👥 people team|люди команда
👤 person user|человек пользователь
🫂 hug community|объятия сообщество
👣 footprints|следы
🧑‍🤝‍🧑 pair couple|пара
`),
  },
  {
    title: "Symbols",
    items: list(`
❤️ red heart love favorite|сердце красное любовь
🧡 orange heart|оранжевое сердце
💛 yellow heart|желтое сердце
💚 green heart|зеленое сердце
💙 blue heart|синее сердце
💜 purple heart|фиолетовое сердце
🖤 black heart|черное сердце
🤍 white heart|белое сердце
💔 broken heart|разбитое сердце
💯 hundred|сто
✅ check done|галочка готово
☑️ checkbox|чекбокс
✔️ tick|отметка
❌ cross no|крестик нет
❓ question|вопрос
❗ exclamation important|важно восклицание
⚠️ warning|предупреждение
🚫 forbidden|запрет
⛔ stop entry|стоп вход
🔴 red circle|красный круг
🟠 orange circle|оранжевый круг
🟡 yellow circle|желтый круг
🟢 green circle|зеленый круг
🔵 blue circle|синий круг
🟣 purple circle|фиолетовый круг
⚫ black circle|черный круг
⚪ white circle|белый круг
🟥 red square|красный квадрат
🟦 blue square|синий квадрат
🟩 green square|зеленый квадрат
🟨 yellow square|желтый квадрат
🔶 orange diamond|оранжевый ромб
🔷 blue diamond|синий ромб
🔺 red triangle|треугольник
♾️ infinity|бесконечность
➕ plus|плюс
➖ minus|минус
➗ divide|деление
✖️ multiply|умножение
🔄 refresh sync|обновить синхронизация
🔁 repeat|повтор
⏩ fast forward|вперед
⏸️ pause|пауза
▶️ play|играть старт
⬆️ up arrow|стрелка вверх
⬇️ down arrow|стрелка вниз
➡️ right arrow|стрелка вправо
🔱 trident|трезубец
⚜️ fleur|лилия
💤 sleep|сон
💭 thought|мысль
💢 anger|злость знак
💥 boom collision|взрыв
💫 dizzy|головокружение
🕐 clock one time|час время
🆕 new|новое
🆓 free|бесплатно
🆘 sos help|сос помощь
🔤 letters abc|буквы
🔢 numbers|цифры
#️⃣ hash|решетка
`),
  },
];

export const EMOJI_ALL: readonly Emoji[] = EMOJI_GROUPS.flatMap((group) => group.items);

/** The emoji that have, for every word of the query, a word beginning with it. */
export function findEmoji(query: string): readonly Emoji[] {
  const needles = query.trim().toLowerCase().replace(/ё/g, "е").split(/\s+/).filter((one) => one !== "");
  return needles.length === 0 ? [] : EMOJI_ALL.filter((one) => needles.every((needle) => ` ${one.words}`.includes(` ${needle}`)));
}
