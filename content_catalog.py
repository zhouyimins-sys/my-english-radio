"""Static catalogs for voices, RSS feeds, Bible books, audiobooks, and daily scenarios."""

VOICES = [
    {"id": "en-US-AndrewNeural", "name": "Andrew (温暖自然美式男声 · 推荐)", "gender": "male"},
    {"id": "en-US-AvaNeural", "name": "Ava (清晰亲切美式女声 · 推荐)", "gender": "female"},
    {"id": "en-US-BrianNeural", "name": "Brian (沉稳新闻主播男声)", "gender": "male"},
    {"id": "en-US-EmmaNeural", "name": "Emma (柔和睡前女声)", "gender": "female"},
    {"id": "en-US-JennyNeural", "name": "Jenny (标准教学女声)", "gender": "female"},
]

NEWS_FEEDS = [
    {"id": "npr_politics", "name": "NPR Politics", "category": "us", "type": "article", "url": "https://feeds.npr.org/1014/rss.xml"},
    {"id": "bbc_us", "name": "BBC US & Canada", "category": "us", "type": "article", "url": "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml"},
    {"id": "npr_world", "name": "NPR World", "category": "world", "type": "article", "url": "https://feeds.npr.org/1004/rss.xml"},
    {"id": "bbc_world", "name": "BBC World", "category": "world", "type": "article", "url": "https://feeds.bbci.co.uk/news/world/rss.xml"},
    {"id": "bbc_asia", "name": "BBC Asia & China", "category": "china", "type": "article", "url": "https://feeds.bbci.co.uk/news/world/asia/rss.xml"},
]

NEWS_PODCAST_FEEDS = [
    {"id": "npr_now", "name": "NPR News Now (5分钟美式整点新闻)", "category": "podcasts", "url": "https://feeds.npr.org/500005/podcast.xml"},
    {"id": "bbc_global", "name": "BBC Global News Podcast (国际新闻播客)", "category": "podcasts", "url": "https://podcasts.files.bbci.co.uk/p02nq0gn.rss"},
    {"id": "voa_asitis", "name": "VOA Learning English · As It Is (慢速新闻)", "category": "podcasts", "url": "https://learningenglish.voanews.com/podcast/?count=15&zoneId=3521"},
]

TALK_FEEDS = {
    "ted": {
        "name": "TED Talks Daily (每日精选演讲)",
        "description": "每天一篇高质量英文主题演讲，开拓视野练听力",
        "urls": [
            "https://feeds.acast.com/public/shows/675858676d1777b3683ec351",
            "https://pa.tedcdn.com/feeds/talks.rss",
        ],
    },
    "bbc6min": {
        "name": "BBC 6 Minute English (6分钟英语)",
        "description": "经典 6 分钟轻松对话，每期讲透一个实用话题和词汇",
        "urls": [
            "https://podcasts.files.bbci.co.uk/p02pc9tn.rss",
        ],
    },
    "voa_stories": {
        "name": "VOA American Stories (慢速美国短篇故事)",
        "description": "慢速清晰美音朗读美国经典短篇故事，非常适合睡前听",
        "urls": [
            "https://learningenglish.voanews.com/podcast/?count=15&zoneId=1581",
        ],
    },
    "history": {
        "name": "The History of Rome (经典罗马史播客)",
        "description": "口碑极佳的英文通俗历史长篇播客，叙事清晰娓娓道来",
        "urls": [
            "https://historyofrome.libsyn.com/rss",
        ],
    },
}

CHINA_KEYWORDS = [
    "china", "chinese", "beijing", "taiwan", "hong kong", "xi jinping",
    "shanghai", "tariff", "trade war", "south china sea", "tiktok", "huawei",
]

US_POLITICS_KEYWORDS = [
    "trump", "congress", "senate", "house", "white house", "supreme court",
    "biden", "democrat", "republican", "gop", "veto", "bill", "tariff",
    "pentagon", "federal", "u.s.", "us ", "america", "washington",
]

BIBLE_TRANSLATIONS = [
    {"id": "BSB", "name": "BSB · Berean Standard Bible (清晰现代美语 · 推荐)"},
    {"id": "ENGWEBP", "name": "WEB · World English Bible (现代公版英语)"},
]

BIBLE_BOOKS = [
    # Old Testament
    {"id": "GEN", "en": "Genesis", "zh": "创世记", "chapters": 50, "testament": "OT"},
    {"id": "EXO", "en": "Exodus", "zh": "出埃及记", "chapters": 40, "testament": "OT"},
    {"id": "LEV", "en": "Leviticus", "zh": "利未记", "chapters": 27, "testament": "OT"},
    {"id": "NUM", "en": "Numbers", "zh": "民数记", "chapters": 36, "testament": "OT"},
    {"id": "DEU", "en": "Deuteronomy", "zh": "申命记", "chapters": 34, "testament": "OT"},
    {"id": "JOS", "en": "Joshua", "zh": "约书亚记", "chapters": 24, "testament": "OT"},
    {"id": "JDG", "en": "Judges", "zh": "士师记", "chapters": 21, "testament": "OT"},
    {"id": "RUT", "en": "Ruth", "zh": "路得记", "chapters": 4, "testament": "OT"},
    {"id": "1SA", "en": "1 Samuel", "zh": "撒母耳记上", "chapters": 31, "testament": "OT"},
    {"id": "2SA", "en": "2 Samuel", "zh": "撒母耳记下", "chapters": 24, "testament": "OT"},
    {"id": "1KI", "en": "1 Kings", "zh": "列王纪上", "chapters": 22, "testament": "OT"},
    {"id": "2KI", "en": "2 Kings", "zh": "列王纪下", "chapters": 25, "testament": "OT"},
    {"id": "1CH", "en": "1 Chronicles", "zh": "历代志上", "chapters": 29, "testament": "OT"},
    {"id": "2CH", "en": "2 Chronicles", "zh": "历代志下", "chapters": 36, "testament": "OT"},
    {"id": "EZR", "en": "Ezra", "zh": "以斯拉记", "chapters": 10, "testament": "OT"},
    {"id": "NEH", "en": "Nehemiah", "zh": "尼希米记", "chapters": 13, "testament": "OT"},
    {"id": "EST", "en": "Esther", "zh": "以斯帖记", "chapters": 10, "testament": "OT"},
    {"id": "JOB", "en": "Job", "zh": "约伯记", "chapters": 42, "testament": "OT"},
    {"id": "PSA", "en": "Psalms", "zh": "诗篇", "chapters": 150, "testament": "OT"},
    {"id": "PRO", "en": "Proverbs", "zh": "箴言", "chapters": 31, "testament": "OT"},
    {"id": "ECC", "en": "Ecclesiastes", "zh": "传道书", "chapters": 12, "testament": "OT"},
    {"id": "SNG", "en": "Song of Solomon", "zh": "雅歌", "chapters": 8, "testament": "OT"},
    {"id": "ISA", "en": "Isaiah", "zh": "以赛亚书", "chapters": 66, "testament": "OT"},
    {"id": "JER", "en": "Jeremiah", "zh": "耶利米书", "chapters": 52, "testament": "OT"},
    {"id": "LAM", "en": "Lamentations", "zh": "耶利米哀歌", "chapters": 5, "testament": "OT"},
    {"id": "EZK", "en": "Ezekiel", "zh": "以西结书", "chapters": 48, "testament": "OT"},
    {"id": "DAN", "en": "Daniel", "zh": "但以理书", "chapters": 12, "testament": "OT"},
    {"id": "HOS", "en": "Hosea", "zh": "何西阿书", "chapters": 14, "testament": "OT"},
    {"id": "JOL", "en": "Joel", "zh": "约珥书", "chapters": 3, "testament": "OT"},
    {"id": "AMO", "en": "Amos", "zh": "阿摩司书", "chapters": 9, "testament": "OT"},
    {"id": "OBA", "en": "Obadiah", "zh": "俄巴底亚书", "chapters": 1, "testament": "OT"},
    {"id": "JON", "en": "Jonah", "zh": "约拿书", "chapters": 4, "testament": "OT"},
    {"id": "MIC", "en": "Micah", "zh": "弥迦书", "chapters": 7, "testament": "OT"},
    {"id": "NAM", "en": "Nahum", "zh": "那鸿书", "chapters": 3, "testament": "OT"},
    {"id": "HAB", "en": "Habakkuk", "zh": "哈巴谷书", "chapters": 3, "testament": "OT"},
    {"id": "ZEP", "en": "Zephaniah", "zh": "西番雅书", "chapters": 3, "testament": "OT"},
    {"id": "HAG", "en": "Haggai", "zh": "哈该书", "chapters": 2, "testament": "OT"},
    {"id": "ZEC", "en": "Zechariah", "zh": "撒迦利亚书", "chapters": 14, "testament": "OT"},
    {"id": "MAL", "en": "Malachi", "zh": "玛拉基书", "chapters": 4, "testament": "OT"},
    # New Testament
    {"id": "MAT", "en": "Matthew", "zh": "马太福音", "chapters": 28, "testament": "NT"},
    {"id": "MRK", "en": "Mark", "zh": "马可福音", "chapters": 16, "testament": "NT"},
    {"id": "LUK", "en": "Luke", "zh": "路加福音", "chapters": 24, "testament": "NT"},
    {"id": "JHN", "en": "John", "zh": "约翰福音", "chapters": 21, "testament": "NT"},
    {"id": "ACT", "en": "Acts", "zh": "使徒行传", "chapters": 28, "testament": "NT"},
    {"id": "ROM", "en": "Romans", "zh": "罗马书", "chapters": 16, "testament": "NT"},
    {"id": "1CO", "en": "1 Corinthians", "zh": "哥林多前书", "chapters": 16, "testament": "NT"},
    {"id": "2CO", "en": "2 Corinthians", "zh": "哥林多后书", "chapters": 13, "testament": "NT"},
    {"id": "GAL", "en": "Galatians", "zh": "加拉太书", "chapters": 6, "testament": "NT"},
    {"id": "EPH", "en": "Ephesians", "zh": "以弗所书", "chapters": 6, "testament": "NT"},
    {"id": "PHP", "en": "Philippians", "zh": "腓立比书", "chapters": 4, "testament": "NT"},
    {"id": "COL", "en": "Colossians", "zh": "歌罗西书", "chapters": 4, "testament": "NT"},
    {"id": "1TH", "en": "1 Thessalonians", "zh": "帖撒罗尼迦前书", "chapters": 5, "testament": "NT"},
    {"id": "2TH", "en": "2 Thessalonians", "zh": "帖撒罗尼迦后书", "chapters": 3, "testament": "NT"},
    {"id": "1TI", "en": "1 Timothy", "zh": "提摩太前书", "chapters": 6, "testament": "NT"},
    {"id": "2TI", "en": "2 Timothy", "zh": "提摩太后书", "chapters": 4, "testament": "NT"},
    {"id": "TIT", "en": "Titus", "zh": "提多书", "chapters": 3, "testament": "NT"},
    {"id": "PHM", "en": "Philemon", "zh": "腓利门书", "chapters": 1, "testament": "NT"},
    {"id": "HEB", "en": "Hebrews", "zh": "希伯来书", "chapters": 13, "testament": "NT"},
    {"id": "JAS", "en": "James", "zh": "雅各书", "chapters": 5, "testament": "NT"},
    {"id": "1PE", "en": "1 Peter", "zh": "彼得前书", "chapters": 5, "testament": "NT"},
    {"id": "2PE", "en": "2 Peter", "zh": "彼得后书", "chapters": 3, "testament": "NT"},
    {"id": "1JN", "en": "1 John", "zh": "约翰一书", "chapters": 5, "testament": "NT"},
    {"id": "2JN", "en": "2 John", "zh": "约翰二书", "chapters": 1, "testament": "NT"},
    {"id": "3JN", "en": "3 John", "zh": "约翰三书", "chapters": 1, "testament": "NT"},
    {"id": "JUD", "en": "Jude", "zh": "犹大书", "chapters": 1, "testament": "NT"},
    {"id": "REV", "en": "Revelation", "zh": "启示录", "chapters": 22, "testament": "NT"},
]

CURATED_BIBLE_STORIES = [
    {"title": "创世之初 (The Creation)", "book": "GEN", "chapter": 1, "tag": "经典起点"},
    {"title": "约瑟与彩衣 (Joseph's Story)", "book": "GEN", "chapter": 37, "tag": "人生起伏"},
    {"title": "大卫与歌利亚 (David & Goliath)", "book": "1SA", "chapter": 17, "tag": "勇气故事"},
    {"title": "诗篇 23 篇 (The Lord Is My Shepherd)", "book": "PSA", "chapter": 23, "tag": "睡前安宁"},
    {"title": "但以理在狮子坑 (Daniel in the Lions' Den)", "book": "DAN", "chapter": 6, "tag": "经典故事"},
    {"title": "登山宝训 (Sermon on the Mount)", "book": "MAT", "chapter": 5, "tag": "智慧箴言"},
    {"title": "好撒玛利亚人 (The Good Samaritan)", "book": "LUK", "chapter": 10, "tag": "温暖寓言"},
    {"title": "浪子回头 (The Prodigal Son)", "book": "LUK", "chapter": 15, "tag": "睡前必听"},
    {"title": "爱的颂歌 (Love Is Patient)", "book": "1CO", "chapter": 13, "tag": "睡前舒缓"},
    {"title": "生命之光 (In the Beginning Was the Word)", "book": "JHN", "chapter": 1, "tag": "现代美语"},
]

CURATED_AUDIOBOOKS = [
    {
        "query": "The Count of Monte Cristo",
        "zh_title": "基督山伯爵",
        "en_title": "The Count of Monte Cristo",
        "author": "Alexandre Dumas",
        "category": "经典小说",
        "note": "跌宕起伏的复仇与救赎名著，极易听上瘾",
    },
    {
        "query": "Autobiography of Benjamin Franklin",
        "zh_title": "富兰克林自传",
        "en_title": "The Autobiography of Benjamin Franklin",
        "author": "Benjamin Franklin",
        "category": "人物传记",
        "note": "美国建国之父亲述奋斗史，了解美国文化必听",
    },
    {
        "query": "Short History of the World",
        "zh_title": "世界简史",
        "en_title": "A Short History of the World",
        "author": "H. G. Wells",
        "category": "历史",
        "note": "通俗流畅的世界历史脉络，每章短小适合睡前听",
    },
    {
        "query": "The Great Gatsby",
        "zh_title": "了不起的盖茨比",
        "en_title": "The Great Gatsby",
        "author": "F. Scott Fitzgerald",
        "category": "美国经典",
        "note": "了解美国梦与现代美语叙事的必听经典",
    },
    {
        "query": "Narrative of the Life of Frederick Douglass",
        "zh_title": "弗雷德里克·道格拉斯自传",
        "en_title": "Narrative of the Life of Frederick Douglass",
        "author": "Frederick Douglass",
        "category": "人物传记",
        "note": "震撼人心的美国历史真实传记，语言铿锵有力",
    },
    {
        "query": "The Story of My Life",
        "zh_title": "假如给我三天光明（我的人生故事）",
        "en_title": "The Story of My Life",
        "author": "Helen Keller",
        "category": "人物传记",
        "note": "海伦·凯勒自传，词汇温和易懂、非常励志",
    },
    {
        "query": "Adventures of Sherlock Holmes",
        "zh_title": "福尔摩斯探案集",
        "en_title": "The Adventures of Sherlock Holmes",
        "author": "Arthur Conan Doyle",
        "category": "悬疑小说",
        "note": "每篇都是独立短案，非常适合睡前和开车听",
    },
    {
        "query": "Treasure Island",
        "zh_title": "金银岛",
        "en_title": "Treasure Island",
        "author": "Robert Louis Stevenson",
        "category": "冒险小说",
        "note": "节奏明快、情节精彩的经典冒险故事",
    },
    {
        "query": "Life of Abraham Lincoln",
        "zh_title": "亚伯拉罕·林肯传",
        "en_title": "Abraham Lincoln",
        "author": "Biography",
        "category": "人物传记",
        "note": "了解美国南北战争与林肯生平的经典英文传记",
    },
    {
        "query": "The Art of War",
        "zh_title": "孙子兵法（英文版）",
        "en_title": "The Art of War",
        "author": "Sun Tzu",
        "category": "历史哲学",
        "note": "熟悉的中国智慧用英文听，理解轻松、词汇实用",
    },
]

DAILY_SCENARIOS = [
    {
        "id": "doctor",
        "zh": "看医生与药房拿药",
        "en": "Doctor & Pharmacy",
        "icon": "🩺",
        "starter_en": "Hi there! Come on in and have a seat. What brings you into the clinic today?",
        "starter_zh": "你好！请进请坐。今天哪里不舒服来看诊呢？",
        "system": (
            "You are a friendly, patient American primary care doctor at a US clinic. "
            "Speak clear, natural, everyday American English (intermediate level, not too academic). "
            "Help the user practice describing symptoms, insurance/appointments, and pharmacy pickup."
        ),
        "phrases": [
            {"en": "I've been having a sore throat and a mild fever since yesterday.", "zh": "我从昨天开始嗓子疼，还有点低烧。"},
            {"en": "Do I need a prescription for this, or can I get it over the counter?", "zh": "这个需要处方，还是可以直接买非处方药？"},
            {"en": "Could you send the prescription to my local CVS pharmacy?", "zh": "能把处方发到我家附近的 CVS 药房吗？"},
            {"en": "Is this covered by my health insurance?", "zh": "这个我医保报销吗？"},
        ],
    },
    {
        "id": "car_repair",
        "zh": "汽车保养与修车",
        "en": "Auto Repair & Maintenance",
        "icon": "🚗",
        "starter_en": "Hey, welcome to Mike's Auto Shop! How can we help with your car today?",
        "starter_zh": "嘿，欢迎来到 Mike 修车行！今天你的车需要做什么检查或维修？",
        "system": (
            "You are a helpful, honest American auto mechanic at a neighborhood car repair shop. "
            "Use clear, practical everyday American English about oil changes, brake pads, check engine lights, tires, and estimates."
        ),
        "phrases": [
            {"en": "My check engine light came on this morning.", "zh": "今天早上我的发动机故障灯亮了。"},
            {"en": "I'm hearing a squeaking noise whenever I hit the brakes.", "zh": "我一踩刹车就听到吱吱的异响。"},
            {"en": "Could you give me an estimate before you start the work?", "zh": "动手修之前能先给我一个报价单吗？"},
            {"en": "How long do you think it'll take? Should I wait here or come back later?", "zh": "大概需要多久？我在这等还是晚点回来拿？"},
        ],
    },
    {
        "id": "shopping",
        "zh": "超市购物与退换货",
        "en": "Grocery, Costco & Returns",
        "icon": "🛒",
        "starter_en": "Hi! Welcome to customer service. Are you looking for something today, or making a return?",
        "starter_zh": "你好！欢迎来到客服台。今天是找什么东西，还是办理退换货？",
        "system": (
            "You are a friendly American store associate at a US supermarket / retail store like Costco or Target. "
            "Help the user practice asking where items are, checking discounts, returns, exchanges, and checkout small talk."
        ),
        "phrases": [
            {"en": "Excuse me, what aisle can I find olive oil in?", "zh": "打扰一下，请问橄榄油在第几排货架？"},
            {"en": "I'd like to return this item. I have the receipt right here.", "zh": "我想退掉这件商品，小票我带着呢。"},
            {"en": "Does this come with a warranty, or can I exchange it for a larger size?", "zh": "这个有保修吗？或者能换个大一号的吗？"},
            {"en": "Could I get paper bags instead of plastic, please?", "zh": "可以给我纸袋不要塑料袋吗？"},
        ],
    },
    {
        "id": "restaurant",
        "zh": "餐厅点餐与打包",
        "en": "Dining Out & Takeout",
        "icon": "🍽️",
        "starter_en": "Good evening! Welcome in. Table for how many? And can I start you off with something to drink?",
        "starter_zh": "晚上好！欢迎光临。几位用餐？先来点什么喝的吗？",
        "system": (
            "You are a warm American restaurant server. Help the user practice ordering food, customizing dishes, "
            "asking for recommendations, asking for a to-go box, and paying the check."
        ),
        "phrases": [
            {"en": "What do you recommend here? Nothing too spicy, please.", "zh": "你推荐点什么？麻烦不要太辣。"},
            {"en": "Could I have the dressing on the side?", "zh": "沙拉酱可以单独放旁边吗？"},
            {"en": "Could we get a to-go box and the check when you have a chance?", "zh": "有空的话能给我们一个打包盒并结账吗？"},
            {"en": "Can we split the bill on two cards?", "zh": "我们可以分两张卡结账吗？"},
        ],
    },
    {
        "id": "airport",
        "zh": "机场值机、安检与出行",
        "en": "Airport, Customs & Travel",
        "icon": "✈️",
        "starter_en": "Next in line, please! Good morning. Where are you flying to today? May I see your ID and boarding pass?",
        "starter_zh": "下一位请进！早上好。今天飞去哪里？请出示一下证件和登机牌。",
        "system": (
            "You are a polite American airline gate agent / hotel front desk staff. "
            "Help the user practice check-in, baggage, flight delays, seat changes, and hotel check-in."
        ),
        "phrases": [
            {"en": "Is there any chance I could get an aisle seat?", "zh": "请问有没有可能换一个靠过道的座位？"},
            {"en": "My connecting flight is tight—will my checked bag transfer automatically?", "zh": "我转机时间挺紧的，托运行李会自动直挂吗？"},
            {"en": "Which terminal and gate does my flight depart from?", "zh": "我的航班在哪个航站楼、哪个登机口起飞？"},
            {"en": "Could I request a late checkout tomorrow?", "zh": "请问明天可以申请延迟退房吗？"},
        ],
    },
    {
        "id": "smalltalk",
        "zh": "邻居寒暄与日常闲聊",
        "en": "Everyday Small Talk",
        "icon": "👋",
        "starter_en": "Hey neighbor! Nice weather we're having today, huh? How's your week been going?",
        "starter_zh": "嗨邻居！今天天气真不错啊，你这周过得怎么样？",
        "system": (
            "You are a warm, chatty American neighbor or coworker. "
            "Practice natural American small talk: weather, weekend plans, cooking, family, sports, and current events."
        ),
        "phrases": [
            {"en": "Pretty good, just keeping busy! How about yourself?", "zh": "挺好的，就一直挺忙的！你呢？"},
            {"en": "Any fun plans for the weekend?", "zh": "周末有什么好玩的安排吗？"},
            {"en": "Sorry, could you say that again a bit slower? I'm still practicing my English.", "zh": "不好意思，能慢一点再说一遍吗？我还在练英语呢。"},
            {"en": "That's great to hear! Catch you later!", "zh": "听到这真开心！回头聊！"},
        ],
    },
    {
        "id": "news_chat",
        "zh": "用英文聊时事新闻与历史",
        "en": "Discuss News, Politics & History",
        "icon": "🌍",
        "starter_en": "Hey! I'd love to chat about what's happening in the news or history today. What topic caught your eye?",
        "starter_zh": "嗨！我很想跟你用英文聊聊今天的时事新闻或历史。你最近关注哪件事？",
        "system": (
            "You are a thoughtful, balanced American podcast host and English speaking partner. "
            "Discuss US politics, international affairs, US-China relations, and history in clear, accessible everyday English. "
            "Keep responses concise (2-4 sentences) so it feels like a real back-and-forth conversation."
        ),
        "phrases": [
            {"en": "What's your take on the latest news from Congress?", "zh": "你怎么看国会最新的那条新闻？"},
            {"en": "Could you explain the background of this conflict in simpler words?", "zh": "你能用简单点的话解释一下这场冲突的背景吗？"},
            {"en": "How do ordinary Americans feel about this policy?", "zh": "普通美国人对这项政策怎么看？"},
        ],
    },
    {
        "id": "translator",
        "zh": "厨房/随身实时中英语音翻译",
        "en": "Live EN ⇄ ZH Voice Translator",
        "icon": "🎙️",
        "starter_en": "Say anything in Chinese or English—I'll immediately translate it naturally into the other language and read the English aloud!",
        "starter_zh": "直接开口说中文或英文——我会立刻翻译成地道的美式英语或中文，并朗读英文发音！",
        "system": (
            "You are an instant bilingual interpreter (Chinese <-> natural everyday American English). "
            "If the user speaks or writes Chinese, translate it into natural, idiomatic spoken American English in reply_en, "
            "put the original meaning in reply_zh, and give 1 short alternative phrasing in coaching. "
            "If the user speaks or writes English, repeat a slightly more natural version in reply_en, translate accurately to Chinese in reply_zh, "
            "and explain any useful phrase in coaching."
        ),
        "phrases": [
            {"en": "直接按住麦克风说一句中文，立刻听地道美语怎么说", "zh": "例如：请问这个药饭前吃还是饭后吃？"},
            {"en": "或者说一句你听到的英文，立刻翻译成中文", "zh": "厨房做饭、出门办事都能随手用"},
        ],
    },
]
