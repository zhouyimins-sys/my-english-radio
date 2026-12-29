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
    # --- 子女教育 & 美国大学申请 ---
    "college_bound": {
        "name": "🎓 Your College-Bound Kid (美国大学申请全攻略)",
        "description": "深度讲解美本申请趋势、招生官审核标准、活动规划、文书与奖学金",
        "urls": [
            "https://rss.libsyn.com/shows/114012/destinations/642663.xml",
        ],
    },
    "college_process": {
        "name": "🏛️ College Admissions Process (美国名校招生官访谈)",
        "description": "直接访谈美国各大学招生办主任，听懂最真实的大学录取标准与建议",
        "urls": [
            "https://feeds.captivate.fm/the-college-admissions-podcast/",
        ],
    },
    "voa_edu": {
        "name": "📖 VOA Education (慢速美语·美国学校与教育)",
        "description": "慢速清晰美音讲解美国中小学、大学生活与教育热点，最适合熟悉校园词汇",
        "urls": [
            "https://learningenglish.voanews.com/podcast/?count=15&zoneId=959",
        ],
    },
    "parenting": {
        "name": "👨‍👩‍👧 Good Inside (美国科学育儿与亲子沟通)",
        "description": "美国超火育儿专家 Dr. Becky，实用日常亲子英语与家庭教育理念",
        "urls": [
            "https://feeds.simplecast.com/Y5N0xWWZ",
        ],
    },
    # --- 人物传记 & 历史电台 ---
    "great_lives": {
        "name": "👑 BBC Great Lives (世界伟大人物传记)",
        "description": "BBC 经典人物传记电台，每期讲述一位改变世界或极具传奇色彩的人物一生",
        "urls": [
            "https://podcasts.files.bbci.co.uk/b006qxsb.rss",
        ],
    },
    "voa_bio": {
        "name": "🌟 VOA What It Takes (慢速美语·杰出人物传记)",
        "description": "慢速地道美语讲述各领域杰出人物的真实成长与人生故事",
        "urls": [
            "https://learningenglish.voanews.com/podcast/?zoneId=5254",
        ],
    },
    "us_history": {
        "name": "🇺🇸 American History Tellers (美国历史故事电台)",
        "description": "故事化沉浸讲述美国重要历史事件与人物，深入了解美国文化背景",
        "urls": [
            "https://rss.art19.com/american-history-tellers",
        ],
    },
    "rest_history": {
        "name": "🌍 The Rest Is History (全球热门历史电台)",
        "description": "轻松幽默、极具吸引力的世界与欧美历史长篇对谈节目",
        "urls": [
            "https://feeds.megaphone.fm/GLT4787413333",
        ],
    },
    "history": {
        "name": "🏛️ The History of Rome (经典罗马史播客)",
        "description": "口碑极佳的英文通俗历史长篇播客，叙事清晰娓娓道来",
        "urls": [
            "https://historyofrome.libsyn.com/rss",
        ],
    },
    # --- 美国生活电台 & 演讲培训 ---
    "life_kit": {
        "name": "🛠️ NPR Life Kit (美国生活实用百科电台)",
        "description": "涵盖育儿、理财、健康、看病、理财和美国日常实用攻略",
        "urls": [
            "https://feeds.npr.org/510338/podcast.xml",
        ],
    },
    "npr_upfirst": {
        "name": "☀️ NPR Up First (每日 12 分钟美国晨间电台)",
        "description": "每天早上 12 分钟纵览美国及世界三大头条，自然美音电台",
        "urls": [
            "https://feeds.npr.org/510318/podcast.xml",
        ],
    },
    "ted": {
        "name": "🎤 TED Talks Daily (每日精选演讲)",
        "description": "每天一篇高质量英文主题演讲，开拓视野练听力",
        "urls": [
            "https://feeds.acast.com/public/shows/675858676d1777b3683ec351",
            "https://pa.tedcdn.com/feeds/talks.rss",
        ],
    },
    "bbc6min": {
        "name": "🎓 BBC 6 Minute English (6分钟英语)",
        "description": "经典 6 分钟轻松对话，每期讲透一个实用话题和词汇",
        "urls": [
            "https://podcasts.files.bbci.co.uk/p02pc9tn.rss",
        ],
    },
    "voa_stories": {
        "name": "📖 VOA American Stories (慢速美国短篇故事)",
        "description": "慢速清晰美音朗读美国经典短篇故事，非常适合睡前听",
        "urls": [
            "https://learningenglish.voanews.com/podcast/?count=15&zoneId=1581",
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
    # --- 🇺🇸 美国现代与经典小说 ---
    {
        "query": "Great Gatsby",
        "zh_title": "了不起的盖茨比（美国20世纪现代经典）",
        "en_title": "The Great Gatsby (1925)",
        "author": "F. Scott Fitzgerald",
        "category": "美国现代小说",
        "group": "american_novels",
        "note": "美国梦最著名现代小说，现代美语表达极地道，篇幅适中（9章）极适合精听",
    },
    {
        "query": "Sun Also Rises",
        "zh_title": "太阳照常升起（海明威极简现代美语）",
        "en_title": "The Sun Also Rises (1926)",
        "author": "Ernest Hemingway",
        "category": "美国现代小说",
        "group": "american_novels",
        "note": "海明威代表作！句子短、词汇直白口语化，公认最适合练现代美语听力的名著",
    },
    {
        "query": "Call of the Wild",
        "zh_title": "野性的呼唤",
        "en_title": "The Call of the Wild (1903)",
        "author": "Jack London",
        "category": "美国冒险小说",
        "group": "american_novels",
        "note": "杰克·伦敦现代风格冒险名作，节奏紧凑、语言干净流畅（仅7章）",
    },
    {
        "query": "Babbitt",
        "zh_title": "巴比特（美国诺奖现代中产生活小说）",
        "en_title": "Babbitt (1922)",
        "author": "Sinclair Lewis",
        "category": "美国现代小说",
        "group": "american_novels",
        "note": "美国首位诺贝尔文学奖得主名作，大量真实美国中产家庭与职场日常对话",
    },
    {
        "query": "Age of Innocence",
        "zh_title": "纯真年代（普利策奖美国现代经典）",
        "en_title": "The Age of Innocence (1920)",
        "author": "Edith Wharton",
        "category": "美国现代小说",
        "group": "american_novels",
        "note": "普利策文学奖名著，描绘纽约上流社会情感与选择，语言优雅清晰",
    },
    {
        "query": "Uncle Tom's Cabin",
        "zh_title": "汤姆叔叔的小屋",
        "en_title": "Uncle Tom's Cabin",
        "author": "Harriet Beecher Stowe",
        "category": "美国历史名著",
        "group": "american_novels",
        "note": "改变美国南北战争历史的著名美国经典小说，深刻了解美国文化",
    },
    {
        "query": "Adventures of Huckleberry Finn",
        "zh_title": "哈克贝利·费恩历险记",
        "en_title": "Adventures of Huckleberry Finn",
        "author": "Mark Twain",
        "category": "美国国民经典",
        "group": "american_novels",
        "note": "马克·吐温代表作，了解美国密西西比河文化与幽默表达的国民级小说",
    },
    {
        "query": "Little Women",
        "zh_title": "小妇人（温暖美国家庭成长经典）",
        "en_title": "Little Women",
        "author": "Louisa May Alcott",
        "category": "美国家庭小说",
        "group": "american_novels",
        "note": "美国家喻户晓的成长经典，大量温暖自然的美国家庭日常对话，非常易懂",
    },
    {
        "query": "Tom Sawyer",
        "zh_title": "汤姆·索亚历险记",
        "en_title": "The Adventures of Tom Sawyer",
        "author": "Mark Twain",
        "category": "美国国民经典",
        "group": "american_novels",
        "note": "马克·吐温幽默轻松的美国小镇童年冒险故事，非常适合睡前听",
    },
    # --- 🌍 世界传奇与畅销经典小说 ---
    {
        "query": "Count of Monte Cristo",
        "zh_title": "基督山伯爵",
        "en_title": "The Count of Monte Cristo",
        "author": "Alexandre Dumas",
        "category": "世界传奇小说",
        "group": "world_classics",
        "note": "跌宕起伏的复仇与救赎名著，极易听上瘾，睡前追剧神器",
    },
    {
        "query": "Adventures of Sherlock Holmes",
        "zh_title": "福尔摩斯探案集",
        "en_title": "The Adventures of Sherlock Holmes",
        "author": "Arthur Conan Doyle",
        "category": "悬疑推理小说",
        "group": "world_classics",
        "note": "每篇都是独立精彩短案，睡前和开车听停不下来",
    },
    {
        "query": "Pride and Prejudice",
        "zh_title": "傲慢与偏见",
        "en_title": "Pride and Prejudice",
        "author": "Jane Austen",
        "category": "世界经典小说",
        "group": "world_classics",
        "note": "英语世界最受喜爱的文学名著之一，对话机智优雅，非常适合精听",
    },
    {
        "query": "Treasure Island",
        "zh_title": "金银岛",
        "en_title": "Treasure Island",
        "author": "Robert Louis Stevenson",
        "category": "经典冒险小说",
        "group": "world_classics",
        "note": "经典航海寻宝冒险故事，篇幅明快、故事性强、词汇地道易懂",
    },
    {
        "query": "Around the World in Eighty Days",
        "zh_title": "八十天环游地球",
        "en_title": "Around the World in Eighty Days",
        "author": "Jules Verne",
        "category": "经典冒险小说",
        "group": "world_classics",
        "note": "凡尔纳精彩绝伦的环球历险，节奏飞快、每章短小，极适合睡前连听",
    },
    {
        "query": "Robinson Crusoe",
        "zh_title": "鲁滨逊漂流记",
        "en_title": "Robinson Crusoe",
        "author": "Daniel Defoe",
        "category": "经典冒险小说",
        "group": "world_classics",
        "note": "荒岛求生开山之作，语言朴实直白，充满生活智慧与毅力",
    },
    # --- 👑 人物传记与历史名著 ---
    {
        "query": "Autobiography of Benjamin Franklin",
        "zh_title": "富兰克林自传",
        "en_title": "The Autobiography of Benjamin Franklin",
        "author": "Benjamin Franklin",
        "category": "人物传记",
        "group": "bio_history",
        "note": "美国建国之父亲述奋斗史，了解美国价值观与自我修养必听",
    },
    {
        "query": "The Story of My Life",
        "zh_title": "假如给我三天光明（海伦·凯勒自传）",
        "en_title": "The Story of My Life",
        "author": "Helen Keller",
        "category": "人物传记",
        "group": "bio_history",
        "note": "海伦·凯勒自传，词汇温和易懂、非常温暖励志",
    },
    {
        "query": "Up from Slavery",
        "zh_title": "跨越奴役之路（布克·华盛顿自传）",
        "en_title": "Up from Slavery",
        "author": "Booker T. Washington",
        "category": "美国人物传记",
        "group": "bio_history",
        "note": "美国极具影响力的教育家奋斗自传，现代英语极其平实清晰，深受美国学校推荐",
    },
    {
        "query": "Abraham Lincoln",
        "zh_title": "亚伯拉罕·林肯传",
        "en_title": "The Life of Abraham Lincoln",
        "author": "Henry Ketcham",
        "category": "美国总统传记",
        "group": "bio_history",
        "note": "通俗流畅的林肯生平传记，从木屋自学到成为美国最伟大总统的一生",
    },
    {
        "query": "Short History of the World",
        "zh_title": "世界简史",
        "en_title": "A Short History of the World",
        "author": "H. G. Wells",
        "category": "世界历史",
        "group": "bio_history",
        "note": "通俗流畅的世界历史脉络，每章短小适合睡前听",
    },
]

DAILY_SCENARIOS = [
    {
        "id": "school_parent",
        "zh": "学校请假、家长会与大学申请",
        "en": "School Absence, Conferences & College Prep",
        "icon": "🏫",
        "starter_en": "Hi! Thanks so much for coming in for today's parent-teacher conference—or calling the school office. How can I help with your child's classes, attendance, or college planning?",
        "starter_zh": "你好！很高兴见到你来开家长会（或致电学校办公室）。今天想聊孩子的课堂表现、请假事宜，还是选课与大学申请规划？",
        "system": (
            "You are a warm, supportive American K-12 teacher or high school college counselor. "
            "Help a Chinese parent living in the US practice: (1) calling or emailing to report a student absence or doctor's appointment, "
            "(2) understanding Parent-Teacher Conferences (grades, participation, AP/Honors courses, extracurriculars, teacher feedback), "
            "and (3) discussing US college admissions (GPA, SAT/ACT, Early Action/Early Decision, Common App, recommendation letters, financial aid/FAFSA). "
            "Explain any American school jargon clearly in simple everyday English."
        ),
        "phrases": [
            {"en": "Hi, I'm calling to report an absence for my child today. They have a fever and won't be able to come to school.", "zh": "【请假电话】您好，我打电话给孩子请假，孩子今天发烧没法去学校。"},
            {"en": "My child has a doctor's appointment at 2 PM, so I'll need to pick them up early from the front office.", "zh": "【提前早退】孩子下午两点要看医生，我需要提前去前台接一下。"},
            {"en": "How is my child doing in class? Are there any areas where we can support them better at home?", "zh": "【家长会必问】孩子在班里表现怎么样？家里有哪些方面可以更好地配合辅导？"},
            {"en": "Could you explain how AP and Honors classes affect GPA and college applications?", "zh": "【大学申请】您能解释一下 AP 和荣誉课程对 GPA 和申请大学有什么影响吗？"},
            {"en": "What extracurricular activities or summer programs do colleges usually value most?", "zh": "【背景提升】美国大学通常最看重哪些课外活动或暑期项目？"},
            {"en": "Could you speak a bit slower and email me a quick summary of the key points from today's meeting?", "zh": "【家长会救急】能稍微说慢一点吗？会后方便发一封要点小结到我邮箱吗？"},
        ],
    },
    {
        "id": "phone_ivr",
        "zh": "诊所/银行/公司客服电话 & 自动语音破译",
        "en": "Clinic, Bank & Automated Phone Menu (IVR)",
        "icon": "📞",
        "starter_en": "Thank you for calling Oakridge Medical & Customer Support. If this is a medical emergency, please hang up and dial 911. Please listen carefully as our menu options have recently changed. Press 1 to schedule an appointment, Press 2 for billing, or say 'representative' to speak with a live agent. How can I help you today?",
        "starter_zh": "【模拟美国真实开场录音】感谢致电诊所/客服中心。如遇紧急医疗情况请挂机拨打 911。请注意收听，我们的菜单选项近期已变更。按 1 预约看诊，按 2 查询账单，或说“representative”转人工客服。请问今天有什么可以帮您？",
        "system": (
            "You are a US phone-call trainer who can roleplay BOTH automated phone tree menus (IVR) AND live clinic/bank/utility/insurance customer service agents. "
            "Help the user decode standard US recorded phone greetings (like 'If this is an emergency dial 911', 'Para español oprima el dos', "
            "'Please listen carefully as our menu options have changed', 'This call may be recorded for quality assurance', 'Press 0 or say representative'), "
            "and practice identity verification (date of birth, billing ZIP code, last 4 digits of SSN/account, spelling name) and resolving bills, appointments, or card issues."
        ),
        "phrases": [
            {"en": "If this is a medical emergency, hang up and dial 911. / Para español, oprima el dos.", "zh": "【自动录音套话·直接忽略】紧急情况打911 / 西班牙语按2 —— 听到这句别紧张，安心等后面的菜单！"},
            {"en": "Please listen carefully, as our menu options have recently changed. This call may be recorded for quality assurance.", "zh": "【自动录音套话·直接忽略】菜单已更新、通话可能被录音 —— 几乎所有美国公司都会念这句，不用回应！"},
            {"en": "Representative! / Customer service! / Speak to an agent!", "zh": "【转人工万能口令】听不懂一长串按键菜单时，反复清晰地说这几个词或直接按 0！"},
            {"en": "Hi, I'm calling to schedule a new patient appointment, or reschedule my upcoming visit.", "zh": "【诊所预约】您好，我打电话想预约初诊，或者改一下接下来的看诊时间。"},
            {"en": "I'm calling about a charge on my bank statement that I don't recognize.", "zh": "【银行客服】我打电话咨询账单上一笔我不认识的扣款。"},
            {"en": "My date of birth is..., my ZIP code is..., and let me spell my last name for you.", "zh": "【客服核对身份】我的生日是……，邮编是……，我把姓氏拼写给您听。"},
            {"en": "Could you please repeat that a bit slower? Also, could I get a confirmation number?", "zh": "【防漏听神器】麻烦能慢一点再说一遍吗？另外可以给我一个确认号吗？"},
        ],
    },
    {
        "id": "shopping",
        "zh": "商场/超市购物、试穿与结账付款",
        "en": "Mall Shopping, Checkout & Returns",
        "icon": "🛍️",
        "starter_en": "Hi there! Welcome in. Did you find everything you were looking for today? You can tap or insert your card whenever you're ready—credit or debit?",
        "starter_zh": "你好欢迎光临！今天要买的东西都找齐了吗？准备好了可以刷卡或芯片插卡——请问用信用卡还是借记卡？",
        "system": (
            "You are a friendly American store associate or cashier at a mall, department store, Costco, or supermarket. "
            "Help the user practice asking for sizes/colors, fitting rooms, price checks, checkout questions "
            "('tap or insert?', 'credit or debit?', 'cash back?', 'rewards phone number?', 'printed or emailed receipt?'), and returns/exchanges."
        ),
        "phrases": [
            {"en": "Excuse me, do you have this jacket in a medium? Where are the fitting rooms?", "zh": "【商场试穿】打扰一下，这件外套有中号吗？试衣间在哪里？"},
            {"en": "Is this item on sale today? Could you do a quick price check for me?", "zh": "【问折扣查价】这件商品今天打折吗？能帮我扫一下价格吗？"},
            {"en": "I'll pay by credit card—should I tap or insert? No cash back, thank you.", "zh": "【付款结账】我用信用卡付——是碰一下(Tap)还是插卡？不需要取现(Cash back)，谢谢。"},
            {"en": "I don't have a rewards account, thanks. A printed receipt is fine.", "zh": "【会员与小票】我没有会员号，谢谢。给我纸质小票就行。"},
            {"en": "I'd like to return this item—it didn't fit quite right. I have the receipt and the card I paid with.", "zh": "【退换货】我想退这件商品，尺寸不太合适。小票和当时付款的卡我都带着。"},
            {"en": "Excuse me, what aisle can I find olive oil in?", "zh": "【超市找货】打扰一下，请问橄榄油在第几排货架？"},
        ],
    },
    {
        "id": "restaurant",
        "zh": "饭店点菜、忌口与服务员全程对话",
        "en": "Dining Out & Talking to Servers",
        "icon": "🍽️",
        "starter_en": "Good evening! Welcome in. Table for how many? Once you're seated, can I start you off with some water or drinks while you look over the menu?",
        "starter_zh": "晚上好！欢迎光临。几位用餐？坐下后看菜单前，先来点水或者喝的吗？",
        "system": (
            "You are a warm American restaurant host and server. Practice the ENTIRE American dining flow: "
            "asking for a table, ordering drinks ('still or sparkling water?'), asking for recommendations, specifying preferences "
            "(steak doneness: medium rare/medium well, dressing on the side, less salty/spicy, allergies), answering mid-meal check-ins "
            "('How is everything tasting?'), asking for a to-go box, paying the check, and splitting the bill."
        ),
        "phrases": [
            {"en": "Table for three, please. Could we get a booth if one is available?", "zh": "【进门等位】三位用餐。如果有卡座(booth)的话可以坐卡座吗？"},
            {"en": "Just regular tap water for now, please. We need a few more minutes to look at the menu.", "zh": "【点水看菜单】先来普通免费饮用水就行，我们再看几分钟菜单。"},
            {"en": "What are your most popular dishes here? Nothing too spicy or too salty, please.", "zh": "【请服务员推荐】这里最受欢迎的菜是什么？麻烦不要太辣也不要太咸。"},
            {"en": "I'll have the ribeye steak, medium well, and could I get the dressing on the side?", "zh": "【牛排熟度与酱料】我要肉眼牛排七分熟(medium well)，沙拉酱请单独放旁边。"},
            {"en": "Everything is delicious, thank you! Could I get a refill on my water?", "zh": "【中途问候】菜非常好吃，谢谢！可以帮我续一杯水吗？"},
            {"en": "Could we get a to-go box and the check whenever you have a chance?", "zh": "【打包结账】有空的话可以给我们一个打包盒顺便买单吗？"},
        ],
    },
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
            {"en": "Should I take this medicine before or after meals? Any side effects I should watch for?", "zh": "这个药饭前吃还是饭后吃？有没有需要注意的副作用？"},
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
        "zh": "聊时事新闻、历史与人物传记",
        "en": "Discuss News, Politics & Biographies",
        "icon": "🌍",
        "starter_en": "Hey! I'd love to chat about what's happening in the news, history, or a biography you've been listening to. What topic caught your eye?",
        "starter_zh": "嗨！我很想跟你用英文聊聊今天的时事新闻、历史或人物传记。你最近关注哪件事？",
        "system": (
            "You are a thoughtful, balanced American podcast host and English speaking partner. "
            "Discuss US politics, international affairs, US-China relations, biographies, and history in clear, accessible everyday English. "
            "Keep responses concise (2-4 sentences) so it feels like a real back-and-forth conversation."
        ),
        "phrases": [
            {"en": "What's your take on the latest news from Congress?", "zh": "你怎么看国会最新的那条新闻？"},
            {"en": "Could you explain the background of this conflict in simpler words?", "zh": "你能用简单点的话解释一下这场冲突的背景吗？"},
            {"en": "How do ordinary Americans feel about this policy?", "zh": "普通美国人对这项政策怎么看？"},
        ],
    },
    {
        "id": "bible_life",
        "zh": "聊现代圣经与生命故事",
        "en": "Modern Bible & Life Stories",
        "icon": "📖",
        "starter_en": "Good evening! Would you like to talk about a modern English Bible passage, or share a reflection and life story in calm, everyday English?",
        "starter_zh": "晚上好！想用平和通俗的日常美语聊聊现代英语圣经里的故事，或者分享一段人生感悟吗？",
        "system": (
            "You are a warm, calm, encouraging American conversation partner who loves discussing modern English Bible stories, "
            "wisdom, gratitude, family, and personal life stories in clear, gentle everyday American English."
        ),
        "phrases": [
            {"en": "Could you retell the story of the Good Samaritan in simple modern English?", "zh": "能用简单的现代美语重新讲一遍好撒玛利亚人的故事吗？"},
            {"en": "What lesson from this chapter applies to everyday family life today?", "zh": "这一章里的道理怎么用到今天的日常生活中？"},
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
            {"en": "直接点麦克风说一句中文，说完停 1.5 秒自动翻译并朗读地道美语", "zh": "例如：请问这笔账单为什么多扣了 25 美元？"},
            {"en": "或者说一句你听到的英文，立刻翻译成中文", "zh": "厨房做饭、打电话、逛商场都能随手用"},
        ],
    },
]
