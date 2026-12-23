import type {SeedContent} from "./content";

const content: SeedContent = {
    groups: {
        eastern: "Eastern Fantasy", western: "Western & Crossover Fantasy", future: "Sci-fi & Apocalypse", history: "History & Antiquity", romance: "Romance",
        modern: "Modern & Realist", mystery: "Mystery & Horror", derivative: "Fan Works", form: "Forms & Lengths",
    },
    genres: {
        "xianxia": {name: "Xianxia", star: "Salt Lake Post", seed: "By a salt lake whose spirit vein is running dry, a letter to a missing master comes back unopened, its seal still wet."},
        "xuanhuan": {name: "Eastern High Fantasy", star: "The Old God's Stone", seed: "A dead god's bones were carved into nine boundary stones. Last night one of them turned over."},
        "wuxia": {name: "Wuxia", star: "Bluestone Ferry", seed: "Seven days of plum rain wash the old debts of three schools up onto Bluestone Ferry."},
        "western-fantasy": {name: "Western Fantasy", star: "The Shadow Pawnshop", seed: "The winter after the star tower fell, the mages began to pawn their shadows."},
        "urban-aura": {name: "Urban Supernatural", star: "Copper Rain", seed: "The morning train passes an old tunnel, and the whole carriage hears a bell ringing overhead."},
        "game-system": {name: "Game & System", star: "The Missing Line", seed: "A countdown appears above everyone in the city. Only your panel is missing a line."},
        "scifi-space": {name: "Space & Future", star: "Three-Hundred-Year Mail", seed: "A remote relay receives a registered letter, posted from the home planet three hundred years ago."},
        "apocalypse": {name: "Apocalypse", star: "Ebb Road", seed: "The sea pulls back ten kilometres and uncovers a rusted highway. The distances on its signs are still changing."},
        "real-history": {name: "Historical", star: "Half a Letter", seed: "Half a secret letter tucked in a grain ledger drags out the salt tax of half a province."},
        "alt-history": {name: "Alternate History", star: "The Red Sand Altar", seed: "On the night of the coronation, the observatory quietly erases one guest star from its records."},
        "palace-intrigue": {name: "Palace Intrigue", star: "The Vermilion Gate", seed: "Late autumn, a marriage contract, and more than a dowry carried in through the vermilion gate."},
        "ancient-farming": {name: "Farming & Trade", star: "The Old Stove", seed: "Three borrowed acres of scrub and one old stove boil down the town's first pan of sugar."},
        "ceo-romance": {name: "High-Society Romance", star: "The Black Umbrella", seed: "A black umbrella, returned on a rainy night, stops two contracts just short of a signature."},
        "campus-youth": {name: "Campus", star: "Three Minutes Dark", seed: "The lights go out for three minutes in evening study. Under the eraser lies a note folded into a star."},
        "modern-urban": {name: "Modern City", star: "The Old Key", seed: "Two in the morning, by a shop's hot counter, two strangers recognise the same old key."},
        "era-story": {name: "Period Fiction", star: "One-Station Radio", seed: "A slow train pulls in at the end of the eighties. In a string bag, a mended radio that finds only one station."},
        "urban-power": {name: "Power Fantasy", star: "The Lost Seal", seed: "On the back of a rejected appraisal is a seal that has been missing for thirty years."},
        "literary-realism": {name: "Literary Realism", star: "Seven Tickets", seed: "The day the old house is emptied, seven unused train tickets fall from the lining of a wardrobe."},
        "mystery-detective": {name: "Mystery", star: "The Dayless Light", seed: "Snowed in at a lighthouse, everyone's watch agrees, and the wall clock runs twelve minutes slow."},
        "supernatural-horror": {name: "Supernatural Horror", star: "Floor Four and a Half", seed: "The lift always pauses at four and a half. Through the gap comes the sandalwood of an old stage."},
        "rule-horror": {name: "Rules Horror", star: "The Seventh Rule", seed: "Seven rules are pasted to the duty-room wall. Someone has scratched away half of the sixth."},
        "fanfic": {name: "Fan Fiction", star: "The Unopened Door", seed: "At a crossing they once missed, you open the door the old characters never tried."},
        "short-story": {name: "Short Story", star: "One Dinner", seed: "Just one dinner: the food is on the table, and the person it was made for has not come."},
        "screenplay": {name: "Screenplay", star: "Act Three Blackout", seed: "Opening night, act three. The lights fail for four seconds, and there is one more person on stage."},
        "interactive-fiction": {name: "Interactive Fiction", star: "Echo Fork", seed: "Each time you choose a road, your companion forgets one thing about you."},
        "trpg": {name: "Tabletop Campaign", star: "Under the Die", seed: "The client only wants a cat found. The advance would buy the whole street."},
    },
    kits: {
        eastern: {
            rules: [
                {name: "Borrowed Breath", text: "Spirit can be borrowed from the land, never owned. You rise as high as you borrow.", cost: "Miss the due date and your oldest memory is collected first."},
                {name: "Bound by Name", text: "Speak your true name to a spirit and you have made a pact.", cost: "Break it, and your name fades from every mouth."},
                {name: "Walk Up", text: "The schools admit only those who climb on foot; anyone who flies in is an attack.", cost: "A school that bends this loses its mountain light for three years."},
            ],
            places: [
                {name: "Saltwater Crossing", text: "The last shallows of the spirit vein. The boat runs only when the moon is thin."},
                {name: "House of Returned Letters", text: "Letters that never arrived. The keeper opens none and records the day each came back."},
            ],
            people: [
                {name: "Shen Tingchao", role: "Lake postman, not yet a disciple", want: "Find his missing master and ask about the letter", secret: "He held back his master's last letter himself"},
                {name: "Xie Zhishuang", role: "Warden sent to close the lake", want: "Keep her school standing when the vein dies", secret: "Half her power was taken from the lake"},
                {name: "Old Ferry", role: "Boatman of moonless nights", want: "Carry his last passenger", secret: "He no longer has a name"},
            ],
            bonds: ["Ordered to stop him, left the gate open", "Ten years of unpaid fares", "Hides her debt to the lake"],
            foe: "The school that closed the lake: they know why the letter came back, and won't say",
            stakes: "When the vein breaks, people on the shore will forget who they are to each other",
        },
        western: {
            rules: [
                {name: "Shadows as Pledge", text: "A shadow can be pawned for one spell beyond your reach.", cost: "Candlelight never warms someone without a shadow."},
                {name: "One Keeper", text: "Only one person can remember a given spell.", cost: "The moment you teach it, you forget it."},
                {name: "The Winter King Hears", text: "After first frost, every oath is overheard.", cost: "An oath-breaker's door will not see spring."},
            ],
            places: [
                {name: "Leantower", text: "The star tower fell across half the town, and people opened shops inside it."},
                {name: "The Shadow Pawnshop", text: "Other people's shadows hang behind the counter. At dusk they move on their own."},
            ],
            people: [
                {name: "Isolde Vaun", role: "Pawnshop apprentice who can sew shadows", want: "Redeem the shadow her mother pawned", secret: "The shadow at her feet is stitched on"},
                {name: "Cassius", role: "Last astrologer of the tower", want: "Redraw the star chart before the next snow", secret: "He brought the tower down"},
                {name: "Rowan", role: "Retired knight, the shop's collector", want: "Earn enough to go south", secret: "He burns a debt for each one he collects"},
            ],
            bonds: ["A shadow for a star chart", "Keeps pushing her debt back", "Once comrades, now silent"],
            foe: "The pawnshop's owner: he is collecting shadows and lacks only one",
            stakes: "Winter will not end, and one by one people will lose their footing on the ground",
        },
        future: {
            rules: [
                {name: "Letters Lag", text: "Messages take the old lanes: eleven years at best.", cost: "By the time a reply lands, the writer is usually gone."},
                {name: "Air Quota", text: "Every breath is registered. Spare ones can be signed over.", cost: "What you sign away never returns, and the month still resets to zero."},
                {name: "No Scrapping", text: "A machine that was given a name may not be scrapped.", cost: "Whoever does serves out its remaining shifts."},
            ],
            places: [
                {name: "Relay Nineteen", text: "The last station on the lane. Half its lights are dead; the rest keep home-planet time."},
                {name: "Ebb Highway", text: "Six lanes risen from the seabed, luggage tags still on the rails."},
            ],
            people: [
                {name: "Lin Yixu", role: "The relay's only mail sorter", want: "Learn who a 300-year-old letter is for", secret: "It is addressed to her staff number"},
                {name: "Arno", role: "Smuggler with an old freighter", want: "Fuel enough to leave the lane", secret: "Someone unregistered lives in his hold"},
                {name: "Stationmaster K", role: "Service machine, forty years on shift", want: "Wait for its relief", secret: "It has edited the message log"},
            ],
            bonds: ["He carries letters, she edits manifests", "Has called her “the new one” for six years", "Each knows one crime of the other's"],
            foe: "The Lane Authority: it wants the relay closed, letter and all",
            stakes: "Close the lane, and everyone aboard stays on today's date for good",
        },
        history: {
            rules: [
                {name: "The Record Stands", text: "No one may alter what the court diarist writes.", cost: "One changed word bars three generations from office."},
                {name: "A Star Finds Its Man", text: "Every guest star on record answers to one living person.", cost: "Erase the star and it answers to you."},
                {name: "No Night Barges", text: "After dark only official lanterns pass the locks.", cost: "Anyone else goes down with the cargo."},
            ],
            places: [
                {name: "Red Sand Altar", text: "An abandoned observatory west of the city. The sand is red and echoes underfoot."},
                {name: "Midnight Lock", text: "The narrowest lock on the canal, where ledgers change hands."},
            ],
            people: [
                {name: "Pei Zhao", role: "Youngest clerk at the observatory", want: "Put the erased star back in the book", secret: "The star answers to him"},
                {name: "Changning", role: "Princess sent to keep the altar", want: "Learn why her father fell in a night", secret: "She knows the hand in the secret letter"},
                {name: "Yan Jiu", role: "Keeper of the Midnight Lock", want: "A quiet winter on the river", secret: "He holds half of the real ledger"},
            ],
            bonds: ["One restores a star, one guards the altar", "Passed the lock on a forged slip", "Saved her once and denies it"],
            foe: "The new emperor's seal-bearer: he ordered the star erased",
            stakes: "Once the star book is sealed, no one can ask how the old emperor died",
        },
        romance: {
            rules: [
                {name: "Paper Binds", text: "Once two houses exchange contracts, the court reads the paper, not the people.", cost: "Whoever withdraws may not marry for three years."},
                {name: "The Stove Can't Lie", text: "Whoever eats can taste how the cook felt.", cost: "A pot cooked over a secret always burns."},
                {name: "Return It Yourself", text: "On this street, what you borrow you hand back in person.", cost: "Send someone else and half the goodwill is gone."},
            ],
            places: [
                {name: "Hillside Yard", text: "Three acres, one old stove, and the last owner's sugar recipe buried by the wall."},
                {name: "Back Lane", text: "Dowries go in at the front; news goes in here. The flower seller knows everything."},
            ],
            people: [
                {name: "Wen He", role: "Embroiderer's daughter, a substitute bride", want: "Save enough to buy back her papers", secret: "She can read, and has read the contract"},
                {name: "Lu Xingjian", role: "Sickly third son with an empty ledger room", want: "Find where his mother's dowry went", secret: "He is not ill"},
                {name: "Nanny Zhou", role: "Keeper of the kitchen, longest in the house", want: "Leave the stove in safe hands", secret: "She swapped the sugar recipe"},
            ],
            bonds: ["Agreed to part in three years; no one mentions the date", "Teaches her the stove, bars her from the store", "Took the scolding for his stolen sweets"],
            foe: "The second branch, who run the house: contract and dowry both passed through their hands",
            stakes: "If her papers change hands, even her name will be one someone else gave her",
        },
        modern: {
            rules: [
                {name: "Doors Know Keys", text: "Locks in the old quarter can't be changed; each knows one key.", cost: "Lose it, and you can only knock on other people's doors."},
                {name: "No Names at Night", text: "After two, people in the shop go by what they last bought.", cost: "Ask someone's name and you won't meet again."},
                {name: "On the Book", text: "Anyone on the street in trouble can put it on the book.", cost: "The day the book is full, the whole street pays."},
            ],
            places: [
                {name: "Twenty-Four Trays", text: "A corner shop whose hot counter has twenty-four trays. After midnight one is lit."},
                {name: "Block Seven", text: "Flats waiting to come down. The numbers are still up, and someone still posts letters."},
            ],
            people: [
                {name: "Xu Zhixia", role: "Night clerk at the corner shop", want: "Find the door the second key opens", secret: "Her family moved out of Block Seven"},
                {name: "Zhou Yu", role: "Temp at the demolition office", want: "Get the last tenant to sign", secret: "The last tenant is his father"},
                {name: "Old Liang", role: "Neighbour who mends radios", want: "Fix the set that finds one station", secret: "He knows the voice on it"},
            ],
            bonds: ["Strangers who know the same key", "She calls him “hot soy milk”", "Ten years without crossing the other's door"],
            foe: "The demolition date at the end of the month, and elders who won't talk",
            stakes: "Once the block is down there is nowhere left to say what was never said",
        },
        mystery: {
            rules: [
                {name: "Twelve Minutes Slow", text: "The lighthouse clock runs twelve minutes slow, and the island goes by it.", cost: "Trust your own watch and you miss a stretch no one will mention."},
                {name: "Rules Only Grow", text: "Rules may be added to the wall, never torn down.", cost: "Tear one down and it happens to someone, once."},
                {name: "Count Before Dark", text: "Every night, before lights-out, call the number of people.", cost: "If the count runs high, someone must be found to fill it."},
            ],
            places: [
                {name: "The Dayless Light", text: "The island's highest point. Its lamp has never gone out, and no ship has ever reported it."},
                {name: "Duty Room", text: "Four walls, seven rules, a window nailed shut from outside."},
            ],
            people: [
                {name: "Chen Mo", role: "Relief keeper, just arrived", want: "Learn why the last keeper left early", secret: "He knew the last keeper"},
                {name: "Jiang Li", role: "Pathologist stranded on the island", want: "Fix the time of death before the snow stops", secret: "Her watch stopped long ago"},
                {name: "Seven", role: "The only child on the island", want: "Someone to finish the count with him", secret: "He is not on the register"},
            ],
            bonds: ["Compare watches, trust neither", "The extra number every night", "He tells only her his dreams"],
            foe: "Whoever wrote the seventh rule is still on the island",
            stakes: "If the count is wrong when the boat comes, someone has to stay and make it right",
        },
        derivative: {
            rules: [
                {name: "One Change", text: "Back inside the old story, only one choice can be changed.", cost: "No one will remember how that moment used to go."},
                {name: "Never Tell", text: "The old characters must not learn they were written.", cost: "Whoever learns stops on that page for good."},
                {name: "Old Wounds Stay", text: "The ending can change; what was suffered cannot.", cost: "Try to erase it, and you feel it once in their place."},
            ],
            places: [
                {name: "The Missed Crossing", text: "Where no one stopped in the original. The street lamp is still on."},
                {name: "The Unopened Door", text: "The key is in the lock. Behind it is another afterwards."},
            ],
            people: [
                {name: "The Late One", role: "The one who remembers the ending", want: "To be on time, this once", secret: "She has changed more than one thing"},
                {name: "The Old Lead", role: "Who thinks nothing has changed", want: "To walk the road he was given", secret: "Sometimes he dreams the first ending"},
                {name: "The Doorkeeper", role: "Unnamed in the original", want: "To be asked his name", secret: "He is the one who left it unlocked"},
            ],
            bonds: ["She knows him; he doesn't know her", "Only he can see what she changed", "One line together, chapter three"],
            foe: "The first ending, always pulling things back",
            stakes: "Miss it again and this door will not open a second time",
        },
        form: {
            rules: [
                {name: "One Night", text: "The story lasts one night and stops at dawn.", cost: "What goes unsaid stays after the full stop."},
                {name: "Every Choice Costs", text: "Take one road, and the people on the other forget you.", cost: "The more you remember, the fewer choices you have."},
                {name: "Blackout Swap", text: "Each blackout, someone else is playing one of the parts.", cost: "Whoever notices must finish the line."},
            ],
            places: [
                {name: "The Round Table", text: "The food is served. Six settings, five people."},
                {name: "Backstage", text: "Nineteen steps from dressing room to stage. Twenty, the night the lights failed."},
            ],
            people: [
                {name: "Song Wan", role: "The one who arranged tonight", want: "To wait until they come", secret: "She never made the date clear"},
                {name: "Old He", role: "The guest by the door", want: "To say one thing and leave", secret: "He is carrying a letter from them"},
                {name: "Xiaoman", role: "The child bringing dishes", want: "To know why no one is eating", secret: "She saw someone come and go"},
            ],
            bonds: ["They meet once a year", "Calls her sister, though she isn't", "He promised to tell her about them"],
            foe: "The one who has not come, and the thing no one will bring up first",
            stakes: "At dawn everyone leaves, and no one knows which year they'll all be here again",
        },
    },
    wild: [
        {star: "The Tidal Library", seed: "A library uncovered three hours each ebb. Every page you borrow costs a dream.", genre: "western-fantasy"},
        {star: "Stopped-Clock City", seed: "A whole city halts at six in the evening. Only the watchmender's own watch goes on.", genre: "mystery-detective"},
        {star: "Bronze Waystation", seed: "Deep in the desert, on sandstorm nights, the living and the old dead share one tea table.", genre: "xianxia"},
        {star: "White Deer Stop", seed: "An empty platform in the rain. The last bus takes only those willing to forget the way home.", genre: "urban-aura"},
        {star: "Folded Cloudboat", seed: "Boats folded from old letters can cross the clouds. The truer the words, the farther they fly.", genre: "short-story"},
        {star: "The Nameless Playhouse", seed: "It opens on the first snow. Everyone in the seats has yet to be born.", genre: "supernatural-horror"},
        {star: "The Fire-Borrower", seed: "One lamp left in the village; each night one house goes to borrow fire. Tonight's house has no door.", genre: "wuxia"},
        {star: "The Second Moon", seed: "Three days after a second moon appears, customs begins to ask for its papers.", genre: "scifi-space"},
    ],
};

export default content;
