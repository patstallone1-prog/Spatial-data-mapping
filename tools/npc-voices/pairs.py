"""Two people overheard: 150 talks. key | types (whose talk it is: A's; empty, anyone's) | A | B | what it's about."""

ROWS = """
ladder||a man who lent a ladder|the neighbor who has it|a ladder lent in March that's now holding up somebody's bookshelf
couch||somebody with a sofa on the sidewalk|their brother-in-law|getting a sofa up three flights; it's been measured wrong
urn||a woman holding a jar|her cousin|whose turn it is to have their uncle's ashes
parrot||a man who minded a parrot for a week|the parrot's owner|what the parrot says now
two_dates||a man with a plan|his friend, the lookout|having booked two dates at the same restaurant on the same night
tooth||somebody with a swollen face|their roommate|refusing to go to the dentist and pulling it themselves
casserole||a woman back from a wake|her sister|who brought the store-bought casserole and said they'd made it
boat||a man who has bought a boat|his wife's friend|a boat that's been bought and not mentioned at home
neighbor_drum||somebody who hasn't slept|the one who lives upstairs|a drum kit
lotto||a man with a ticket|the workmate who picks the numbers|a winning ticket worth eleven dollars, split nine ways
raccoon||somebody with a scratched arm|their neighbor|a raccoon that's living in the roof and has been named
van||a man who borrowed a van|the van's owner|a smell in the van
stoop_sale||a woman selling on her steps|a man haggling|a lamp, and whether it was his lamp to begin with
wig||a man in a new hat|his oldest friend|hair, and where it's gone
wedding_seat||a bride's mother|the caterer|where to seat a man nobody will sit with
alibi||somebody in trouble at home|their friend|where they both were on Thursday
fake_ill||somebody off sick|the workmate who's seen them|being seen at the beach while off sick
key||a landlady|her tenant|how many copies of the key there are now
tattoo||somebody with a bandaged arm|their friend who can spell|a new tattoo with a word missing
hot_tub||a man with a hose|his downstairs neighbor|something heavy and wet that's been put on a roof
statue||a woman who carves|the man who ordered it|a statue that's meant to be him
dna||somebody who took a family test|their brother|results nobody in the family wanted
choir||a singer|another singer|who's flat, and who's going to tell them
goat||a man holding a rope|a woman in good shoes|why there's a goat
piano||two people under a piano|the other one under it|how much further, and who had the idea
crossbow||a boy's uncle|the boy's father|a birthday present that's been taken away
bingo||an old woman|her rival|somebody cheating at bingo
dead_plant||somebody just back from vacation|the one who had one job|every plant
psychic||a woman who's paid for a reading|her unimpressed friend|what the psychic said about March
fridge||one roommate|the other roommate|a labelled shelf, and a missing chicken
coat||a woman in a coat|the woman who thinks it's her coat|a coat, from a party
minister||a man who's been ordained online|the couple's friend|doing a wedding he's not ready for
crypto||a man who's got in early|the cousin he's asking|an investment that's a sure thing
funeral_song||one brother|another brother|what to play at the funeral
snake||somebody with a lidded box|their roommate|an empty box
speech||a best man|the groom's sister|a speech she's just read
marathon||a man who trained|the man who didn't|who finished ahead of whom
casting||an actor|his agent|a part with no words
taxes||somebody with a carrier bag of receipts|their friend who's an accountant|nine years of taxes
bees||a man with a swollen eye|the woman who keeps bees|whose bees they were
hostage_dog||a woman|her ex|which weekends he gets the dog
barbecue||a host|the guest who's early|a fire that isn't out
loan||a man who lent four hundred|the man who's just bought sneakers|four hundred dollars
elevator||somebody who was stuck in an elevator|the one who pressed all the buttons|two hours in an elevator, and what was confessed
burglar||somebody who's been burgled|their neighbor, who saw|what the neighbor didn't do about it
baby_name||an expectant father|his mother|a name
tent||somebody who's never camped|somebody who has|a trip, and a list
mover||a man with a van|the woman whose things they are|something marked fragile
rash||somebody hiding their hands|their friend|something they touched in the park
ghost||somebody in a cheap apartment|the friend who's stopping over|why it's cheap
trombone||a teenager's father|the music teacher|giving up the trombone
drone||a man looking at a roof|the man who owns the roof|a thing on his roof
fence||one neighbor|another neighbor|eleven inches
magician||a birthday parent|a magician|the rabbit
stag||one friend|the friend who organised it|a bachelor party weekend at a pottery class
fishing||a man with a bucket|a man with a better bucket|what's in the bay and what's a lie
recipe||a woman|her brother's new wife|a family recipe that's been put online
ring||a man with a ring in his pocket|the friend who's holding him up|asking her today
ring_back||a woman with a ring in her pocket|her friend|how you give one back
sleepwalk||somebody in yesterday's clothes|the roommate who followed them|where they went in the night
trailer||a man who's towing something|the one directing him backwards|left, and the other left
lawsuit||somebody in a neck brace|the friend who was there|whether it happened
vegan||somebody eating|the friend who's told everyone they're vegan|what's in the bun
clown||a man in half a costume|his ride home|a party that went badly
flood||the one with wet carpets|the one with the washing machine|a flood, and which floor started it
gift||somebody with a wrapped box|the person who gave it to them last year|a present that's come home
jury||somebody on a jury|somebody who wants to know|a case they can't talk about
haircut||somebody under a hood|the friend who cut it|a haircut done for free
poker||a man with no watch|the man wearing it|last night's game
scooter||somebody limping|whoever hired it|who pays for a scooter that's in the bay
vows||a groom|the friend writing them for him|what he feels about her, in under a minute
twin||one twin|the other twin|an exam only one of them sat
smoke_alarm||a woman with a broom|her upstairs neighbor|something that's been beeping for nine days
reunion||somebody who's lost weight for it|the friend who won't go|a school reunion
museum||somebody who touched it|somebody who saw|a thing in a museum that's now in two bits
ferret||a man with a moving sleeve|the woman he's borrowing an apartment from|no pets
cake||somebody with a cake box|the one who sat next to it|a cake with a handprint in it
will||one niece|another niece|what their aunt really said about the house
passport||somebody flying tonight|the one who tidied|a passport
cult||somebody back from a retreat|their sister|the retreat
fight_club||a man with a black eye|his wife's brother|what he's telling people
chess||an old man|another old man|a move from last Tuesday
mustache||a man|his boss's assistant|a mustache he's been told to lose
bike_theft||somebody who's found their own bike|the person riding it|a bike
street_clean||one car owner|another car owner|which day the sweeper comes, and a car that has gone
hill||somebody at the bottom of the hill|somebody at the top of it|parking uphill, and a handbrake
night_nurse|nurse|a nurse|another nurse|a patient who won't leave
nurse_bed|nurse|a nurse|a porter|a bed that's gone missing with somebody in it
nurse_lunch|nurse|a nurse|a new nurse|what you do and don't eat out of the staff fridge
nurse_doc|nurse|a nurse|another nurse|a doctor who's got everybody's name wrong for a year
slab|contractor|a builder|his foreman|concrete that's setting with something in it
wrong_wall|contractor|a builder|another builder|a wall that's come down and shouldn't have
inspector|contractor|a builder|the electrician|an inspector who's early
invoice|contractor|a plumber|the plumber's nephew|a customer who won't pay, and the faucet he took back
scaffold|contractor|a roofer|another roofer|who's going up there
lunch_truck|contractor|a builder|another builder|whose turn it is to buy
standup|tech|somebody who writes software|somebody who manages them|a thing that was meant to be finished
pivot|tech|a founder|the other founder|what the company does now
layoff|tech|somebody in a lanyard|somebody who's just handed theirs in|a meeting that took four minutes
robot|tech|an engineer|the engineer who drove it|a robot that's got out
desk|tech|one office worker|another|whose turn it is to sit by him
password|tech|somebody from support|a man who's right|a password
equity|tech|somebody with shares|somebody with rent|what the shares are worth
kitchen_fire|cook|a cook|another cook|who called in, and who's doing the dishes
chef|cook|a cook|the new cook|what the chef threw
critic|cook|a cook|a waiter|a table of one who's writing things down
knife|cook|one cook|another cook|a borrowed knife
soup|cook|a cook|the owner|what's in the soup today
route|busdriver|a bus driver|another bus driver|a man who rides to the end and back all day
bus_goat|busdriver|a driver|the relief driver|what's been left on the back seat
cab_fare|busdriver|a cab driver|another cab driver|a fare that ran for it
cab_app|busdriver|a cab driver|a driver who's gone over to the apps|what he made last night, after gas
signal|busdriver|a bus driver|a mechanic|a noise
wrong_parcel|courier|a courier|another courier|a parcel that's been signed for by a dog
stairs|courier|a courier|the courier with the good route|a street with no elevators
soup_bag|courier|a food courier|another food courier|soup
bike_rain|courier|a courier|the dispatcher|brakes
night_door|security|a guard|the guard taking over|something on the camera
badge|security|a guard|a guard|a man who works here and hasn't got his badge, every day
mall|security|a guard|his supervisor|whether he was asleep
keys|security|a guard|the cleaner|forty keys, one door
latte|barista|a barista|another barista|a customer's name, and what was written on the cup
tips|barista|a waitress|a waitress|who took the big table's tip
closing|barista|a barman|a bartender|who's staying to close
rota|barista|one barista|another|a swapped shift that never got swapped back
regular|barista|a waitress|the cook|a man who sends it back every day
exam|student|a student|another student|an essay due in an hour
room_hunt|student|a student|another student|a room that's a closet
group|student|a student|a student who's done nothing|a group project
loan_student|student|a student|their older brother|money for a book that isn't a book
nap_war|parent|a father|a mother|whose turn it was
school_gate|parent|a mother|another mother|what one child bit
nits|parent|a father|another father|who's got it, and who had who over on Saturday
bake_sale|parent|a mother|the organiser|forty cupcakes, by tomorrow
hamster|parent|a father|a mother|whether that's the same hamster
dog_name|dogwalker|a dog owner|another dog owner|two dogs with the same name
dog_ate|dogwalker|a dog walker|the dog's owner|what's going to come out, and when
dog_love|dogwalker|a dog owner|another dog owner|two dogs who can't be allowed to meet
pension|retiree|a retired man|another retired man|who's died
hip|retiree|a retired woman|her friend|whose operation was worse
grandson|retiree|a grandmother|her neighbor|what the grandson says he does for a living
dominoes|oldtimer|an old man|another old man|a game that's gone on since 1988
old_bar|oldtimer|an old man|the barman's daughter|a bar that's now a place for juice
quake|oldtimer|an old woman|a man who's just moved here|where to stand in an earthquake
lost_map|tourist|a tourist|the other tourist|whose idea it was to walk
cable_car|tourist|a tourist|their teenager|an hour in a line
shorts|tourist|a man in shorts|his wife|the weather he was promised
split_time|jogger|a runner|a faster runner|how far that really was
knee|jogger|a runner|their friend, eating|a knee
""".strip().splitlines()
ROWS = [r for r in ROWS if r.count("|") == 4]
PAIRS = [tuple(p.strip() for p in r.split("|")) for r in ROWS]
