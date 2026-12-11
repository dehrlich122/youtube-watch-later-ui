// The built-in sample library M1 runs on: 120 invented videos from 60 invented channels, written as compact
// tables and expanded into `Video` records. Deterministic: ids, first-seen dates and watched flags are derived
// from each video's position, never from the clock or a random number generator.
import type { Energy, Format, Genre, Library, Video } from "shared";

type Row = [
  title: string,
  length: string,
  uploaded: string,
  format: Format,
  energy: Energy,
  subTopics: string[],
  viewCount: number,
  summary: string,
];
type Channel = [name: string, genre: Genre, videos: Row[]];

const CHANNELS: Channel[] = [
  ["Quanta Drift", "Math & Data", [
    ["Why 0.999... Really Equals 1", "14:22", "2019-06-11", "Explainer", "Medium", ["number systems", "proofs"], 3_400_000, "Three different proofs that a repeating nine is exactly one."],
    ["The Strangest Number We Know", "21:05", "2023-02-17", "Explainer", "Medium", ["prime numbers", "number theory"], 2_100_000, "Why one unproven conjecture about primes kept mathematicians arguing for a decade."],
    ["Every Probability Rule in Ten Minutes", "10:48", "2021-09-03", "Explainer", "Medium", ["probability"], 5_600_000, "Independence, conditioning and Bayes, one rule at a time."],
    ["How Long Is a Standard Deviation?", "0:52", "2025-04-02", "Explainer", "Medium", ["statistics", "shorts"], 890_000, "A one-minute answer about spread and the bell curve."],
    ["Linear Algebra, Explained Slowly", "1:02:41", "2024-08-20", "Lecture & Talk", "Deep", ["linear algebra", "matrices"], 1_300_000, "An hour-long, patient walk through vectors, matrices and eigenvalues."],
    ["The Maths of Starling Murmurations", "17:36", "2016-11-08", "Explainer", "Medium", ["modelling", "emergence"], 4_200_000, "How a data model with three simple rules reproduces a flock."],
    ["What Is a Correlation?", "12:09", "2014-03-25", "Explainer", "Medium", ["statistics", "data"], 2_900_000, "From scatter plots to why correlation is not causation."],
  ]],
  ["Field Notes with Ana Ruiz", "Other", [
    ["A Year in a Tidal Pool", "38:14", "2022-05-30", "Documentary", "Light", ["marine life", "seasons"], 640_000, "One rock pool filmed through four seasons."],
    ["Tracking Lynx in the Pyrenees", "26:50", "2020-01-14", "Documentary", "Medium", ["wildlife", "conservation"], 410_000, "Camera traps and snow tracks in search of a rare cat."],
    ["Birdsong at Dawn, Unnarrated", "1:31:07", "2025-03-21", "Documentary", "Light", ["birds", "ambient"], 220_000, "Ninety minutes of a spring dawn chorus with no talking."],
  ]],
  ["Deep Sea Log", "Other", [
    ["Living at 4,000 Metres", "47:33", "2018-07-19", "Documentary", "Medium", ["deep sea", "biology"], 1_800_000, "Creatures that thrive in crushing pressure and total darkness."],
    ["The Whale Fall Ecosystem", "19:21", "2015-10-02", "Documentary", "Medium", ["oceans", "ecology"], 960_000, "What happens on the seabed for fifty years after a whale dies."],
  ]],
  ["The Slow Thought", "Philosophy", [
    ["Is a Meaningful Life Enough?", "23:40", "2024-10-09", "Essay", "Medium", ["ethics", "meaning"], 310_000, "A patient look at what philosophers have said about meaning and happiness."],
  ]],
  ["Chalkboard Hour", "Math & Data", [
    ["Fourier Transforms, Worked Through", "1:48:12", "2012-09-15", "Lecture & Talk", "Deep", ["signals", "calculus"], 150_000, "A full lecture on Fourier series with chalkboard maths."],
  ]],
  ["Byte Workshop", "Tech & Apps", [
    ["Build a Home Server From Old Parts", "32:18", "2023-06-07", "Tutorial", "Medium", ["self-hosting", "hardware"], 780_000, "Turning a retired laptop into a quiet file and media server."],
    ["Git Rebase Without Fear", "18:44", "2021-02-23", "Tutorial", "Deep", ["git", "programming"], 1_100_000, "Interactive rebase, step by step, with a safety net."],
    ["Passwords Are Broken: Passkeys Explained", "11:30", "2024-02-12", "Explainer", "Medium", ["security", "passkeys"], 920_000, "How passkeys replace passwords and what can still go wrong."],
    ["One Terminal Trick a Day: Week 1", "0:45", "2026-01-08", "Tutorial", "Light", ["shell", "shorts"], 120_000, "A 45-second shell shortcut."],
    ["Why Your Wi-Fi Is Slow", "15:02", "2019-12-03", "Explainer", "Light", ["networking"], 2_300_000, "Channels, interference and where to put the router."],
  ]],
  ["Circuit Garden", "Tech & Apps", [
    ["Soldering for Absolute Beginners", "24:10", "2017-04-18", "Tutorial", "Medium", ["electronics", "soldering"], 1_500_000, "Irons, flux and the five joints everyone gets wrong."],
    ["A Weather Station on a Microcontroller", "41:27", "2022-10-25", "Tutorial", "Deep", ["microcontrollers", "sensors"], 260_000, "Wiring, code and a solar panel for a garden weather station."],
    ["Teardown: A 1985 Pocket Calculator", "16:55", "2013-08-12", "Review", "Light", ["teardown", "retro computing"], 430_000, "What is inside, and why it still works after forty years."],
  ]],
  ["Kernel Panic Podcast", "Tech & Apps", [
    ["Episode 112: The Open Source Funding Problem", "1:24:33", "2024-05-16", "Podcast & Interview", "Medium", ["open source", "funding"], 85_000, "Two maintainers on burnout, sponsorship and who pays for infrastructure."],
    ["Episode 140: How Compilers Got Fast Again", "2:02:10", "2025-09-04", "Podcast & Interview", "Deep", ["compilers", "performance"], 61_000, "A long conversation about rewriting a compiler in a faster language."],
  ]],
  ["Pixel Bench", "Tech & Apps", [
    ["The Best Budget Phone of 2026?", "13:48", "2026-03-19", "Review", "Light", ["phones", "buying guide"], 1_700_000, "Five cheap phones compared on camera, battery and screen."],
  ]],
  ["Ages of Iron", "History", [
    ["The Bronze Age Collapse", "58:12", "2020-06-28", "Documentary", "Deep", ["ancient history", "bronze age"], 6_400_000, "How a web of kingdoms around the Mediterranean fell within fifty years."],
    ["Rome's Worst Emperor? It's Complicated", "27:45", "2018-02-09", "Essay", "Medium", ["ancient rome"], 3_100_000, "Separating the gossip from the evidence about Caligula."],
    ["The Silk Roads in Maps", "22:30", "2022-03-14", "Explainer", "Light", ["trade", "maps"], 1_900_000, "Animated maps of the routes, the goods and the empires along them."],
    ["Vikings Beyond the Raids", "1:12:05", "2024-11-30", "Documentary", "Medium", ["vikings", "medieval"], 2_700_000, "Farmers, traders and settlers from Dublin to Kyiv."],
    ["Why Did the Hittites Vanish?", "33:58", "2026-06-12", "Documentary", "Medium", ["ancient history"], 980_000, "An empire that disappeared from memory until the 1900s."],
  ]],
  ["The Forgotten Archive", "History", [
    ["The Great Stink of 1858", "19:47", "2016-05-23", "Documentary", "Light", ["victorian london", "public health"], 720_000, "How one hot summer forced London to build its sewers."],
    ["Letters From a Lighthouse Keeper", "44:20", "2021-11-11", "Documentary", "Light", ["letters", "maritime"], 340_000, "A keeper's letters home, read over archive photographs."],
    ["The Year Without a Summer", "28:06", "2012-12-04", "Documentary", "Medium", ["climate", "1816"], 1_200_000, "A volcano in Indonesia and a cold, hungry 1816 across the world."],
  ]],
  ["Battle Atlas", "History", [
    ["Hastings, Hour by Hour", "3:15:40", "2019-10-14", "Documentary", "Deep", ["medieval", "battles"], 2_200_000, "The battle of 1066 reconstructed in real time with maps."],
    ["Napoleon's Russian Campaign in 20 Minutes", "20:02", "2015-07-30", "Explainer", "Medium", ["napoleonic wars", "maps"], 4_800_000, "The march to Moscow and back, told with a single animated map."],
  ]],
  ["Salt & Ember", "Food & Cooking", [
    ["Perfect Roast Chicken, No Fuss", "12:35", "2021-04-04", "Tutorial", "Light", ["roasting", "weeknight"], 2_400_000, "Dry brine, high heat, and a pan sauce from the drippings."],
    ["Sourdough From Scratch: Day 1 to Loaf", "46:18", "2020-03-27", "Tutorial", "Medium", ["bread", "sourdough"], 5_100_000, "Starter, schedule, shaping and the first bake."],
    ["Five Sauces Every Cook Should Know", "23:12", "2023-09-19", "Tutorial", "Medium", ["sauces", "technique"], 1_400_000, "Five mother sauces and a weeknight dish for each."],
    ["Fire-Pit Flatbreads", "8:47", "2025-07-11", "Tutorial", "Light", ["outdoor cooking", "bread"], 530_000, "A two-ingredient dough cooked straight on the coals."],
    ["Knife Skills in One Minute", "0:59", "2024-06-03", "Tutorial", "Light", ["knife skills", "shorts"], 2_000_000, "The claw grip, shown once, slowly."],
    ["A Whole Day of Cooking for the Week", "1:37:25", "2026-09-28", "Vlog", "Light", ["meal prep"], 410_000, "Seven meals cooked in one Sunday, filmed start to finish."],
  ]],
  ["Weeknight Pantry", "Food & Cooking", [
    ["Ten-Minute Noodles From the Cupboard", "9:58", "2022-01-24", "Tutorial", "Light", ["noodles", "quick meals"], 870_000, "Three noodle dishes from store-cupboard staples."],
    ["What to Cook When the Fridge Is Empty", "14:40", "2024-01-15", "Tutorial", "Light", ["pantry", "budget"], 650_000, "Eggs, rice, tins and a plan."],
  ]],
  ["Bake Theory", "Food & Cooking", [
    ["Why Cookies Spread: An Experiment", "18:22", "2018-11-21", "Explainer", "Medium", ["baking", "food science"], 1_600_000, "Twelve batches, one variable at a time."],
  ]],
  ["Lofi Lantern", "Music & Relaxation", [
    ["Rainy Night Lofi Mix", "3:02:11", "2021-10-31", "Music", "Light", ["lofi", "study music"], 9_800_000, "Three hours of quiet beats for reading or work."],
    ["Autumn Piano Lofi", "1:05:30", "2024-09-22", "Music", "Light", ["lofi", "piano"], 3_300_000, "An hour of soft piano loops."],
  ]],
  ["Analog Hearts", "Music & Relaxation", [
    ["Analog Hearts - Paper Moon (Official Video)", "4:12", "2017-08-18", "Music", "Light", ["indie pop"], 12_000_000, "The band's breakout single."],
    ["Analog Hearts - Live at the Old Mill", "1:18:44", "2025-05-09", "Music", "Light", ["indie pop", "live concert"], 760_000, "A full concert from their spring tour."],
  ]],
  ["The Theory Shed", "Music & Relaxation", [
    ["Why This Chord Sounds Sad", "11:16", "2019-03-12", "Explainer", "Medium", ["music theory", "harmony"], 2_100_000, "The minor fourth, and the songs that lean on it."],
    ["Odd Time Signatures, Felt Not Counted", "16:40", "2022-07-07", "Explainer", "Deep", ["music theory", "rhythm"], 540_000, "Playing in 7 and 5 by feel, with examples."],
    ["Analysing a Bach Fugue Bar by Bar", "52:09", "2014-01-20", "Lecture & Talk", "Deep", ["classical", "counterpoint"], 380_000, "Subject, answer and stretto in one fugue, bar by bar."],
  ]],
  ["Live at Room 9", "Music & Relaxation", [
    ["Session: Mara Quinn, Three Songs", "13:05", "2023-12-01", "Music", "Light", ["folk", "live session"], 95_000, "A singer-songwriter's acoustic set in a small studio."],
  ]],
  ["Frame by Frame", "Film & TV", [
    ["How Silent Films Told Jokes", "21:33", "2016-02-14", "Essay", "Medium", ["silent film", "comedy"], 2_600_000, "The visual gags that sound cinema forgot."],
    ["The Long Take, Explained", "15:49", "2020-08-05", "Essay", "Medium", ["cinematography"], 1_900_000, "Why some directors refuse to cut, and what it costs them."],
    ["Colour Grading Through the Decades", "26:27", "2023-04-26", "Essay", "Medium", ["colour", "cinematography"], 830_000, "From Technicolor to the teal-and-orange era."],
    ["What Makes a Great Opening Scene", "18:03", "2026-02-20", "Essay", "Medium", ["screenwriting"], 470_000, "Five films' first minutes, taken apart."],
  ]],
  ["Cutting Room Talk", "Film & TV", [
    ["An Editor on Cutting a Thriller", "1:09:55", "2021-06-17", "Podcast & Interview", "Medium", ["editing", "interview"], 120_000, "A feature-film editor on pace, suspense and deleted scenes."],
    ["Ranking Every Season Finale We Watched This Year", "2:31:20", "2025-12-22", "Podcast & Interview", "Light", ["tv", "rankings"], 64_000, "Two hosts argue their way through a year of television."],
  ]],
  ["Slow Cinema Club", "Film & TV", [
    ["Review: A Quiet Film About a Lighthouse", "9:30", "2024-03-08", "Review", "Light", ["film review"], 41_000, "A short, spoiler-free review of an arthouse release."],
  ]],
  ["Puddle & Pip", "Kids", [
    ["Pip Learns to Count to Twenty", "1:44:18", "2022-12-09", "Other", "Light", ["counting", "preschool"], 1_300_000, "A long, gentle compilation of counting songs for little ones."],
    ["Why Is the Sky Blue? (For Kids)", "19:42", "2024-07-24", "Explainer", "Light", ["science for kids", "colours"], 880_000, "A friendly puppet explains rainbows and blue skies."],
    ["The Rise and Fall of the Sandcastle", "42:51", "2017-10-29", "Other", "Light", ["stories", "seaside"], 2_400_000, "Three bedtime stories about a very tall sandcastle."],
    ["Make Your Own Cardboard Robot", "24:06", "2026-10-15", "Tutorial", "Light", ["crafts for kids", "recycling"], 210_000, "A grown-up and a child build a robot from a delivery box."],
  ]],
  ["Deutsch mit Lena", "German Learning", [
    ["German Cases in Fourteen Minutes", "28:33", "2019-05-06", "Explainer", "Medium", ["grammar", "cases"], 3_700_000, "Nominative, accusative and dative, with a rule for each."],
    ["A Week of German Listening Practice", "3:48:02", "2025-01-12", "Other", "Light", ["listening", "beginners"], 690_000, "Slow, clear conversations to follow along with for a week."],
  ]],
  ["Cozy Quest", "Music & Relaxation", [
    ["Relaxing Island Builder, No Commentary", "2:14:39", "2023-08-02", "Vlog", "Light", ["cosy games", "no commentary"], 300_000, "Two hours of quiet building."],
  ]],
  ["Late Bus Comedy", "Comedy", [
    ["Every Group Chat Ever", "3:41", "2018-04-01", "Other", "Light", ["sketch"], 7_200_000, "A sketch about the five people in every group chat."],
    ["The Office Fire Drill", "5:12", "2020-11-19", "Other", "Light", ["sketch", "work"], 4_100_000, "A fire drill goes very, very slowly."],
    ["Late Bus Live: Full Show", "1:03:27", "2024-12-13", "Other", "Light", ["sketch", "live show"], 380_000, "The troupe's first full live show, recorded in Leeds."],
  ]],
  ["Sketchbook Collective", "Comedy", [
    ["If Museums Had Customer Service", "4:05", "2015-09-09", "Other", "Light", ["sketch"], 2_800_000, "A sketch about trying to return a painting."],
    ["Behind the Sketch: Writing Room Diary", "22:18", "2022-08-30", "Vlog", "Light", ["comedy writing", "behind the scenes"], 150_000, "A week in the writers' room."],
  ]],
  ["Dry Humour Daily", "Comedy", [
    ["Rating Things That Don't Need Rating", "0:38", "2026-05-04", "Other", "Light", ["shorts"], 1_100_000, "Today: a perfectly ordinary spoon."],
  ]],
  ["Civic Desk", "News & Society", [
    ["How a Bill Actually Becomes Law", "17:20", "2019-01-29", "Explainer", "Medium", ["government", "legislation"], 1_000_000, "Committees, amendments and the parts textbooks skip."],
    ["Housing Costs, Explained With One Chart", "12:44", "2023-03-02", "Explainer", "Medium", ["housing", "economics"], 740_000, "Why rents rose faster than wages, decade by decade."],
    ["What Local Councils Actually Do", "25:51", "2025-10-21", "Explainer", "Medium", ["local government"], 160_000, "Bins, buses, planning and budgets."],
  ]],
  ["Policy in Plain English", "News & Society", [
    ["The Debate Over a Four-Day Week", "35:09", "2024-04-18", "Essay", "Deep", ["work", "policy"], 410_000, "The trials, the results and the objections."],
    ["Voting Systems Compared", "29:14", "2016-10-24", "Explainer", "Medium", ["elections", "voting systems"], 1_700_000, "First past the post, ranked choice and proportional representation side by side."],
  ]],
  ["Urban Futures", "Cities & Urban Planning", [
    ["Cities Without Cars: Three Case Studies", "51:36", "2022-06-15", "Documentary", "Medium", ["urbanism", "transport"], 620_000, "Three city centres that closed their streets to traffic."],
  ]],
  ["Money Without Jargon", "Money & Finance", [
    ["Index Funds in Eight Minutes", "8:02", "2020-02-11", "Explainer", "Light", ["investing", "index funds"], 2_300_000, "What they are and why fees matter so much."],
    ["How Inflation Eats Savings", "14:27", "2022-09-06", "Explainer", "Medium", ["inflation", "savings"], 1_200_000, "A worked example over twenty years."],
    ["Reading a Payslip, Line by Line", "10:15", "2025-08-26", "Tutorial", "Light", ["personal finance", "tax"], 300_000, "Tax codes, deductions and what to check."],
  ]],
  ["Founders at Dawn", "Money & Finance", [
    ["From Market Stall to 40 Shops", "1:15:48", "2023-11-07", "Podcast & Interview", "Medium", ["entrepreneurship", "retail"], 88_000, "A bakery founder on growing slowly."],
  ]],
  ["Supply Chain Stories", "Money & Finance", [
    ["The Journey of a Shipping Container", "31:24", "2018-09-13", "Documentary", "Medium", ["logistics", "trade"], 3_900_000, "One box, followed from factory to shop shelf."],
  ]],
  ["Ink and Bone", "Painting & Drawing", [
    ["Drawing Hands Is Easier Than You Think", "20:55", "2021-01-18", "Tutorial", "Medium", ["drawing", "anatomy"], 1_400_000, "Simple shapes first, details last."],
    ["Inking a Comic Page in Real Time", "2:46:30", "2024-02-27", "Tutorial", "Light", ["comics", "inking"], 140_000, "A full page inked from pencils, with commentary."],
  ]],
  ["Type Talk", "Art, Books & Culture", [
    ["Why Every Brand Uses the Same Font Now", "13:39", "2022-11-03", "Essay", "Medium", ["typography", "branding"], 2_000_000, "The rise of the geometric sans and what it says about us."],
  ]],
  ["Studio Visit", "Art, Books & Culture", [
    ["A Glassblower's Studio", "18:28", "2019-08-22", "Documentary", "Light", ["glass", "craft"], 560_000, "A day in a small glassblowing workshop."],
  ]],
  ["Clay Corner", "Art, Books & Culture", [
    ["Throwing a Tall Vase", "0:55", "2026-04-14", "Tutorial", "Light", ["pottery", "shorts"], 900_000, "One pull on the wheel, sped up."],
  ]],
  ["Ten Minute Mobility", "Health & Fitness", [
    ["Ten Minutes for Stiff Hips", "10:20", "2021-03-08", "Tutorial", "Light", ["mobility", "hips"], 4_400_000, "A follow-along routine for desk workers."],
    ["Morning Stretch, No Equipment", "12:05", "2023-01-02", "Tutorial", "Light", ["stretching", "morning routine"], 2_600_000, "A gentle start to the day."],
    ["Shoulders and Upper Back Reset", "9:45", "2025-02-17", "Tutorial", "Light", ["mobility", "posture"], 1_100_000, "For anyone who works at a laptop."],
  ]],
  ["Run Club Radio", "Health & Fitness", [
    ["Couch to 5K: What Nobody Tells You", "1:01:12", "2024-03-25", "Podcast & Interview", "Medium", ["running", "beginners"], 72_000, "Coaches on injuries, pacing and motivation."],
  ]],
  ["Sleep Science Today", "Health & Fitness", [
    ["What Caffeine Does to Your Sleep", "16:18", "2020-10-07", "Explainer", "Medium", ["sleep", "caffeine"], 1_800_000, "Half-lives, adenosine and the afternoon coffee."],
  ]],
  ["Home Fix Diaries", "Daily Life & Vlogs", [
    ["A Saturday of Small Repairs", "5:03", "2017-06-26", "Vlog", "Light", ["home life", "repairs"], 3_500_000, "One tap, one squeaky door and a very ordinary Saturday."],
    ["Slow Sunday at Home With Tea and Chores", "4:30", "2022-02-08", "Vlog", "Light", ["home life", "weekend"], 1_300_000, "Laundry, a blocked sink and an afternoon of quiet."],
  ]],
  ["Spreadsheet Sensei", "Productivity & Planning", [
    ["Pivot Tables in Ten Minutes", "10:58", "2019-09-17", "Tutorial", "Medium", ["spreadsheets", "data"], 2_900_000, "From raw rows to a summary table."],
    ["Build a Budget Spreadsheet From Scratch", "34:40", "2024-12-30", "Tutorial", "Medium", ["spreadsheets", "budgeting"], 480_000, "Categories, formulas and a chart that updates itself."],
  ]],
  ["Knot Know-How", "Daily Life & Vlogs", [
    ["Six Knots for Everyday Life", "7:22", "2014-05-19", "Tutorial", "Light", ["knots", "outdoors"], 6_100_000, "Bowline, clove hitch and four more, tied slowly."],
  ]],
  ["Sawdust Sundays", "Art, Books & Culture", [
    ["Building a Workbench With Hand Tools", "1:52:16", "2020-12-06", "Tutorial", "Medium", ["woodworking", "hand tools"], 1_000_000, "A full build, start to finish, with no power tools."],
    ["Five Beginner Woodworking Mistakes", "13:11", "2023-07-16", "Tutorial", "Light", ["woodworking", "beginners"], 670_000, "And how to avoid each one."],
  ]],
  ["Loom & Needle", "Art, Books & Culture", [
    ["Your First Crochet Granny Square", "22:44", "2021-12-12", "Tutorial", "Light", ["crochet", "beginners"], 2_200_000, "From slip knot to finished square."],
  ]],
  ["Paper Engineering", "Art, Books & Culture", [
    ["Pop-Up Card Mechanisms", "15:36", "2018-03-03", "Tutorial", "Medium", ["paper craft", "pop-up"], 890_000, "V-folds, layers and pull tabs."],
  ]],
  ["Slow Train Diaries", "Travel & Places", [
    ["Across Norway by Train", "2:08:44", "2019-07-28", "Vlog", "Light", ["rail travel", "norway"], 1_500_000, "Oslo to Bodø, filmed from the window seat."],
    ["Overnight Sleeper to the Highlands", "38:27", "2025-11-02", "Vlog", "Light", ["rail travel", "scotland"], 240_000, "A night train from London to Fort William."],
  ]],
  ["Backroads Japan", "Travel & Places", [
    ["A Week on the Kumano Kodo", "54:19", "2023-05-22", "Vlog", "Medium", ["hiking", "japan"], 980_000, "Walking the old pilgrimage trail through the Kii mountains."],
  ]],
  ["Island Hopper", "Travel & Places", [
    ["Azores on a Budget", "19:08", "2026-08-07", "Vlog", "Light", ["islands", "budget travel"], 130_000, "Three islands in nine days."],
  ]],
  ["Balcony Botanist", "Daily Life & Vlogs", [
    ["Growing Tomatoes in Pots", "14:13", "2022-04-11", "Tutorial", "Light", ["container gardening", "tomatoes"], 1_200_000, "Varieties, compost and watering on a small balcony."],
    ["Keeping Herbs Alive Indoors", "0:57", "2026-03-05", "Tutorial", "Light", ["herbs", "shorts"], 450_000, "Light, water and the one mistake everyone makes."],
  ]],
  ["Small Space Living", "Daily Life & Vlogs", [
    ["Tour: A 28 m² Flat That Feels Big", "11:52", "2024-08-08", "Vlog", "Light", ["small spaces", "interiors"], 3_000_000, "Storage and layout ideas from a tiny city flat."],
  ]],
  ["The Habit Lab", "Productivity & Planning", [
    ["Why Habits Fail After Two Weeks", "16:47", "2021-08-23", "Essay", "Medium", ["habits", "psychology"], 1_700_000, "What the research says about motivation and routine."],
    ["A Calmer Way to Plan the Week", "21:20", "2025-06-30", "Tutorial", "Light", ["planning", "productivity"], 360_000, "A weekly review in twenty minutes."],
  ]],
  ["Book Notes Weekly", "Art, Books & Culture", [
    ["Ten Books, Ten Minutes Each", "1:44:05", "2023-10-10", "Review", "Medium", ["books", "summaries"], 210_000, "Ten non-fiction books, each summarised and judged."],
  ]],
  ["Mind Matters", "Psychology & Mental Health", [
    ["How Anxiety Works in the Brain", "15:24", "2022-11-24", "Explainer", "Medium", ["anxiety", "neuroscience"], 1_900_000, "What happens in the body during worry, and why it tires you out."],
    ["A Therapist on Burnout, Hour by Hour", "1:21:30", "2026-07-20", "Podcast & Interview", "Deep", ["burnout", "therapy"], 500_000, "A long conversation about recognising and recovering from burnout."],
  ]],
  ["Climbing Daily", "Health & Fitness", [
    ["Footwork Drills for New Climbers", "8:36", "2024-05-29", "Tutorial", "Light", ["climbing", "technique"], 410_000, "Quiet feet and precise placements."],
  ]],
  ["Morning Brief World", "News & Society", [
    ["Morning Brief: 18 November 2026", "9:12", "2026-11-18", "News", "Light", ["world news", "daily briefing"], 200_000, "The day's main stories in under ten minutes."],
    ["The Year in Review: 2024", "48:05", "2024-12-28", "News", "Medium", ["year in review"], 1_400_000, "The stories that shaped the year."],
  ]],
  ["Local Wire", "News & Society", [
    ["Flood Defences: What Changed After the Storm", "6:40", "2025-02-03", "News", "Medium", ["local news", "climate"], 58_000, "A short report on the town's new flood barriers."],
  ]],
  ["Ambient Window", "Other", [
    ["Rain on a Tin Roof, 4 Hours", "4:00:00", "2020-09-14", "Other", "Light", ["ambient", "rain sounds"], 15_000_000, "Four hours of rain, no music."],
  ]],
  ["Morning Intentions", "Mindset & Manifestation", [
    ["A Ten-Minute Morning Visualisation", "17:57", "2013-04-27", "Tutorial", "Light", ["visualisation", "morning routine"], 330_000, "A guided practice for setting intentions before the day starts."],
  ]],
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** First-seen dates fall in the three years before this, the date the sample was written. */
const SAMPLE_DATE = "2026-11-29T00:00:00.000Z";
const SEEN_UNTIL = Date.parse(SAMPLE_DATE);
const SEEN_FROM = Date.parse("2023-11-29T00:00:00.000Z");
/** Steps of the golden ratio, modulo 1, spread values evenly over [0, 1) with no random number generator. */
const GOLDEN = 0.618033988749895;

/** "h:mm:ss" or "m:ss" to seconds. */
function seconds(clock: string): number {
  return clock.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

function expand(): Video[] {
  const videos: Video[] = [];
  CHANNELS.forEach(([channelName, genre, rows], c) => {
    for (const [title, length, uploaded, format, energy, subTopics, viewCount, summary] of rows) {
      const n = videos.length;
      const uploadedAt = Date.parse(`${uploaded}T00:00:00.000Z`) + (8 + ((n * 7) % 12)) * HOUR;
      const seenFrom = Math.max(uploadedAt + HOUR, SEEN_FROM);
      const spread = ((n + 1) * GOLDEN) % 1;
      const firstSeenAt = Math.floor((seenFrom + spread * (SEEN_UNTIL - seenFrom)) / MINUTE) * MINUTE;
      videos.push({
        id: `sample-${String(n + 1).padStart(4, "0")}`,
        title,
        channelName,
        channelId: `UC-sample-channel-${String(c + 1).padStart(2, "0")}`,
        lengthSeconds: seconds(length),
        uploadedAt: new Date(uploadedAt).toISOString(),
        firstSeenAt: new Date(firstSeenAt).toISOString(),
        genre,
        subTopics,
        format,
        energy,
        summary,
        viewCount,
        watched: n % 24 === 7,
        hidden: false,
      });
    }
  });
  return videos;
}

/** The sample backlog: 120 videos, a few already watched, none hidden. */
export const sampleLibrary: Library = { videos: expand(), updatedAt: SAMPLE_DATE };
