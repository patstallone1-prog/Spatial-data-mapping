"""What people in the street are stuck in when you stop beside them: 60 conversations, and what you can say to each.

  id [adult] [only] [when=...]
  what they're stuck in, as told to them
  Word: one way you say it / another          (your character's own words)
  >> Word: one way / another                   a second step, under the word above
"""

ROWS = """
again only
This same stranger has already bothered you a few minutes ago, and has come back again. You're done being bothered.
Forgot: Forgot to ask you something. / One more thing.
>> Ask: It's a small thing. / Real quick, I swear.
>> Forget: Lost it. It's gone. / Nah. Forget it.
Bored: Slow day. You're it. / Nobody else is out here.
Company: I like talking to you. / You're the best thing on this block.

bumped only
A stranger has just walked right into you, and has stopped, and you're not letting it go yet.
Sorry: My bad. / That one's on me.
>> Hurt: You hurt? / Anything broken?
>> Move: So are we done? / Can I go now?
Blame: You walked into me. / Maybe look up next time.
Whatever: You'll live. / It's a sidewalk. It happens.

busy
You're in the middle of something and late for the thing after it. You want this over before it starts.
Quick: Ten seconds. / It's one question.
>> Time: What time is it? / You got the time?
>> Lost: Which way's Chestnut? / Where's the water from here?
Walk: I'll walk with you. / Keep going, I'll keep up.
Rude: Jesus, okay. / Who raised you?

directions
You're lost, and you'd rather die than say so. You need somewhere you've walked past twice.
Where: Where are you trying to get to? / What's the address?
>> Down: It's downhill. Keep going. / Down till your feet get wet.
>> Phone: You have a phone, right? / Ask your phone.
Guess: No idea. Try left. / I'm making this up, but left.
Price: Five bucks and I'll tell you. / What's it worth?

bus
The bus sign has said four minutes for twenty-five minutes. You've started to take it personally.
Walk: You could've walked it by now. / It's nine blocks. Walk.
>> Hill: It's not that steep. / Hills are free.
>> Knees: Knees bad? / What's wrong with your legs?
Wait: It'll come. / Three'll show up at once.
Cab: Get a cab. / Split a cab?

clipboard
You're paid by the signature, you've got a clipboard, and you've had two all day, and one of them was fake.
Sign: Give me the pen. / Fine. Where do I sign?
>> Name: I'm not using my real name. / Any name do?
>> What: What did I just sign? / What's it for?
No: Not signing that. / Put the pen away.
Pay: What do they pay you? / How much a name?

compliment
Something about the way this stranger looks has set you off, and you're going to say it. It isn't quite a compliment.
What: What's that supposed to mean? / Say that again?
>> Jacket: It was on sale. / It was my brother's.
>> You: You look worse. / And who dressed you?
Thanks: I'll take that. / Finally, somebody noticed.
Mean: Harsh. / You kiss people with that mouth?

delivery
You've got a delivery for somebody who isn't answering, and the app is counting down.
Take: Give it to me, I live there. / I'll take it.
>> Proof: You need my name? / What, a signature?
>> Keep: What's in it? / Smells good.
Dump: Leave it on the step. / Just dump it.
Call: Call them again. / Try the other buzzer.

dog
Your dog has sat down in the middle of the sidewalk and has decided it lives there now. This is the third time in an hour.
Name: What's it called? / Who's this?
>> Pet: Can I touch it? / It bite?
>> Dumb: That's a dumb name. / Who picked that?
Pull: Just pull it. / Pick it up.
Food: Give it something. / Got a treat?

favour_hand adult
You need a second pair of hands for four minutes and you're not going to call it a favor.
Sure: Fine. Four minutes. / What do I hold?
>> Heavy: How heavy is it? / That's more than four minutes.
>> Pay: What's in it for me? / I charge by the box.
No: Bad back. / Not a chance.
Why: Why me? / You've got no friends?

food
You've just had the worst meal of your life for thirty-one dollars and somebody is going to hear about it.
What: What was it? / What'd they give you?
>> Sick: You going to be sick? / You're a little green.
>> Refund: Get your money back. / Did you pay?
Where: Where was this? / Which place?
Snob: Learn to cook. / Thirty-one? That's on you.

fog when=fog
The fog's in, you dressed for the other side of the hill, and you're freezing in what you thought was a good shirt.
Coat: Where's your coat? / You're new here.
>> Lend: You're not having mine. / Twenty bucks for the jacket.
>> Shop: Buy a sweatshirt. / There's a guy sells hoodies.
Nice: I like the fog. / It's the best part.
Wait: It'll burn off. / Gone by two.

fog_karl when=fog
You're having an argument with the fog. Somebody gave it a name, as if that helped.
Name: Who named it? / It's got a name?
>> Dumb: That's stupid. / Grow up.
>> Mine: I'd call it Steve. / I'd have named it something worse.
View: Where'd the bridge go? / Paid for a view, huh?
Quiet: At least it's quiet. / It's kind of pretty.

hills
You're halfway up the hill with nothing left, pretending you've stopped to look at something.
Rest: You dying? / Sit down a second.
>> Water: Need water? / I've got gum.
>> Push: Want me to push? / I'll get behind you.
Top: You're nearly there. / Two more blocks.
Bet: Race you. / Ten bucks says you don't make it.

kid only
You're a kid, seven or eight, out on the sidewalk, very busy with something important that no grown-up would understand.
What: What are you doing? / What's that?
>> Play: Can I play? / What do I do?
>> Win: Who's winning? / Did you win?
Name: What's your name? / Who are you?
Mom: Where's your mom? / Is that your dad?

lost_phone
You've lost your phone. You've been calling it from somebody else's, and a man keeps picking up.
Call: Call it again. / Let me talk to him.
>> Threat: Tell him we're coming. / Tell him it's got a tracker.
>> Pay: Offer him money. / What does he want?
Last: Where'd you have it last? / Check your pockets.
Gone: It's gone. / Say goodbye to it.

money adult
You need eleven dollars, right now, and you've got a reason so stupid that you'd better just tell the truth.
Give: Here. Eleven. / Fine. Take it.
>> Back: I want it back. / When do I see it again?
>> Real: That's not the real reason. / Come on. What's it for?
No: I've got nothing. / Get a job.
Why: Why eleven? / Eleven exactly?

neighbors
Your upstairs neighbor does something at three every morning, and you've got it narrowed down to two things.
What: What two things? / Is it furniture?
>> Worse: I'd have guessed worse. / That's not so bad.
>> Listen: You've been listening. / Write it down, do you?
Knock: Go up and knock. / Say it to his face.
Move: Move out. / So leave.

night when=night
It's late, and nobody with any sense is out. You're out, and so are they, and you've each noticed.
You: So what's your excuse? / Couldn't sleep?
>> Work: Just got off. / Working.
>> None: Haven't got one. / None of your business.
Safe: Is it safe out here? / Should I be worried?
Food: Anything still open? / Where's a guy eat?

rain when=rain
It's raining, your umbrella has died in your hands, and you're under somebody's awning waiting for it to let up.
Share: Move over. / Room under there?
>> Close: You're standing on me. / This is cozy.
>> Long: How long have you been here? / You live here now?
Run: Just run. / It's only water.
Umbrella: Nice umbrella. / That thing's dead.

rent adult
Your landlord's put the rent up again and called it 'an adjustment', in a letter, with a smiley face on it.
Price: How much? / What's he want?
>> Fight: Fight it. / Don't pay it.
>> Room: I've got a couch. / You could get a roommate.
Oakland: Oakland's nice. / Move to Fresno.
Landlord: Where's he live? / I'd pay him a visit.

seagull
A seagull has just taken your lunch out of your hand. It's standing over there with it, looking right at you.
Get: Go get it. / You're bigger than it.
>> Fight: Get in there. / Kick it.
>> Scared: You're scared of a bird. / It's a bird.
Laugh: That's the best thing I've seen all day. / It planned that.
Buy: Get another one. / I'd let it go.

smalltalk
There's a hole in the street that's been there for nine months, with a cone in it. You've got theories.
Theory: So what is it? / Go on, then.
>> Crazy: You need sleep. / You're out of your mind.
>> More: What else? / I believe you.
Cone: The cone moved. / Somebody dressed the cone.
City: They'll never fix it. / Your taxes at work.

sun when=sun
The sun's out, a rare thing. Everybody's lost their minds and half their clothes, and you've got to go to work.
Skip: Call in sick. / Don't go.
>> Lie: Say it's food poisoning. / Tell them your car died.
>> Boss: What's he going to do? / They can't fire everybody.
Burn: You're burning. / You're turning pink.
Tomorrow: It'll be fog by four. / Enjoy it, it's leaving.

ticket adult
You've just had a parking ticket. You were gone ninety seconds. You counted.
Fight: Contest it. / Take it to court.
>> Win: You'd win. / I beat one once.
>> Bribe: Did you offer him something? / Cry. It works.
Sign: There's a sign right there. / It's street cleaning, genius.
Price: What's the damage? / How much is that now?

traffic
The whole street's been jammed for half an hour, and you've worked out whose fault it is. It's one man, and you can see him.
Who: Which one? / Where is he?
>> Tell: Go tell him. / Knock on his window.
>> Worse: I'd have done the same. / That's my cousin.
Walk: Leave the car. / Get out and walk.
Honk: Everybody honk. / Lean on the horn, that'll fix it.

weekend
You said yes to something this weekend, months ago, when it was far away. Now it's here.
What: What is it? / What'd you say yes to?
>> Sick: Be sick. / Break your leg.
>> Go: It won't be that bad. / Free food, though.
Swap: I'll go for you. / I'd swap with you.
Refuse: Learn to say no. / That's your own fault.

wind when=wind
The wind's just taken your hat, and it's halfway to Oakland, and it was a good hat.
Chase: Go after it. / It's right there, run.
>> Gone: It's in the bay. / A gull's wearing it.
>> Buy: How much was it? / Get one with a string.
Hair: That's why you wore the hat. / Hair's looking good.
Mine: I saw a guy pick it up. / Finders keepers.

work adult
You've done nine hours for a man who can't spell your name, and he's just asked you to come back in.
Quit: Quit. / Walk out.
>> Rent: And the rent? / Got anything saved?
>> Now: Call him now. I'll wait. / Do it. On speaker.
Money: Is it double pay? / What's he paying?
Name: How's he spell it? / What does he call you?

late_friend
You've been waiting forty minutes for somebody who keeps saying they're two minutes away.
Ditch: Go without them. / Ditch them.
>> Text: Tell them you've left. / Say you're already there.
>> Always: They always do this? / Why do you still ask them?
Wait: I'll wait with you. / Give it two more minutes.
Lying: They're still in bed. / They're not even dressed.

bet_settle
You've got a bet on with somebody, forty dollars, and you need a stranger to settle it: is a hot dog a sandwich, or worse.
Yes: It's a sandwich. / Obviously a sandwich.
>> Cut: I want ten of that. / Where's my share?
>> Sure: Final answer. / I'd swear to it.
No: Not a sandwich. / In what world?
Dumb: Forty bucks on that? / You two need help.

locked_out
You're locked out of your own place, in your socks, and the locksmith wants three hundred dollars.
Window: Any window open? / Go in the back.
>> Boost: I'll give you a boost. / Climb on my back.
>> Cops: They'll think you're a burglar. / Somebody's going to call the cops.
Spare: Who's got the spare? / Under the mat?
Pay: Pay the man. / Three hundred? I'm in the wrong job.

ex_inside adult
Your ex is in the place across the street, with somebody, laughing. You're not going in. You're absolutely not going in.
Enter: Go in. / Walk right past them.
>> Escort: Take me. I'll be your date. / I'll hold your arm.
>> Say: What would you say? / Practice on me.
Who: Who's that with them? / Better looking than you?
Home: Go home. / Not worth it.

wrong_dress
You've turned up dressed for a costume party. It wasn't a costume party.
What: What are you supposed to be? / I have to ask.
>> Good: It's a good one, though. / Points for effort.
>> Swap: I'll swap you my jacket. / Lose the hat, at least.
Stay: Go back in. Own it. / They'll remember you.
Who: Who told you it was? / Somebody set you up.

watch_bag
You need somebody to watch a bag for two minutes. You'd rather not say what's in it.
What: What's in it? / Is it moving?
>> Truth: That's a lie. / Try again.
>> Fine: Two minutes. / Go on. I'm counting.
Pay: Twenty bucks. / That's going to cost you.
No: Not touching that. / I've seen that movie.

sell_watch adult
You're selling a watch out of your coat. It's a very good watch, if nobody turns it over.
Look: Let me see it. / Turn it over.
>> Fake: It says 'Rolax'. / The hands don't move.
>> Offer: Five bucks. / I'll give you a sandwich.
Where: Where'd you get it? / Whose was it?
No: I've got a phone. / I know what time it is.

street_preach
You've worked out that something enormous is going on with the pigeons, and it's time that somebody knew.
What: What about them? / Tell me.
>> Proof: Prove it. / Have you got photos?
>> In: I knew it. / I've always said so.
Pills: You been sleeping? / When did you last eat?
Pigeons: They're listening. / That one's looking at us.

haircut_bad
You've just had a haircut, it's a catastrophe, and you've got to be somewhere in twenty minutes where people will see it.
Truth: It's bad. / Oh, no.
>> Hat: Buy a hat. / Pull the hood up.
>> Sue: You paid for that? / Go back and yell.
Lie: It's not that bad. / It's bold.
Who: Who did that to you? / Was it dark?

boat_buy adult
You've bought a boat, off a man, for cash, and you've just found out it's not where he said it was.
Where: So where is it? / Where'd he say it was?
>> Swim: It's under the water, isn't it. / It's a submarine now.
>> Him: Find him. / What'd he look like?
Paper: Did you get a receipt? / Anything in writing?
Laugh: You bought a boat. / From a man.

spare_ticket
You've got two tickets for a show tonight, nobody to go with, and you'd sooner sell them than be seen alone.
Buy: How much? / What do you want for them?
>> Low: I'll give you ten. / That's robbery.
>> Real: Are those real? / That's a photocopy.
Go: Go by yourself. / Who cares, go alone.
Who: Who dropped out? / Who ditched you?

speech_help
You're giving a toast tonight for somebody you can't stand. You've got nothing nice, and you've tried.
Nice: Say something about the hair. / Say she's punctual.
>> Funny: Tell the bad story. / Go for the throat.
>> Short: Say cheers and sit down. / Four words. Done.
Drink: Get drunk first. / Drink, then talk.
Why: Why'd they ask you? / Why can't you stand them?

diet
You're on the ninth day of eating nothing you like. You can smell the bakery from here.
Eat: Eat something. / One won't kill you.
>> Buy: I'll get you one. / Stay there. I'm getting two.
>> Tell: I won't tell. / Who's going to know?
Days: How long's left? / Nine days?
Why: What's it for? / Who's making you?

quit_smoke
You've quit smoking since Monday. You're standing downwind of a stranger who's smoking, on purpose.
Resist: Don't do it. / Monday's a long way back.
>> Gum: Chew something. / Try a toothpick.
>> Slap: Want me to slap you? / I'll hit it out of your hand.
Cave: Just have one. / You look terrible. Have one.
Shake: You're shaking. / You're sniffing a man.

phone_mom
Your mother's coming to stay, she's on the train, and there are eleven things she can't see.
What: What things? / Start with the worst.
>> Hide: Put it in the closet. / Bathtub. Curtain. Done.
>> Tell: Just tell her. / She already knows.
When: When's she get in? / How long have you got?
Burn: Burn it down. / Move.

job_first
It's your first day somewhere, you said you could do it, and you can't.
Job: What's the job? / What'd you tell them?
>> Video: Watch a video. / Look it up in the bathroom.
>> Fake: Nod a lot. / Carry a clipboard.
Run: Run now. / Don't go back in.
Truth: Tell them. / Come clean.

hiding adult
You're hiding from somebody, right now, behind this stranger. Don't turn around.
Who: Who? / Which one?
>> Owe: How much do you owe him? / What'd you do?
>> Left: He's coming over. / He's looking right at you.
Cover: Stay behind me. / Pretend we're talking.
Sell: I'm telling him. / Hey! Over here!

car_noise
Your car's making a noise. The man at the garage has said a number, and you're walking around the block to think about it.
Noise: What kind of noise? / Do the noise.
>> Bad: That's bad. / That's the expensive one.
>> Radio: Turn the radio up. / Then don't listen.
Number: What'd he say? / How much?
Dump: Leave it with him. / Push it in the bay.

band
Your band's got a show tonight. The drummer has just joined another band, by text.
Me: I can drum. / How hard can it be?
>> Prove: Boom, crash. There. / I've got hands.
>> No: Forget I said it. / I hit one once.
Without: Play without him. / Nobody listens to the drums.
Name: What's the band called? / Would I know you?

ufo when=night
You've just seen a light over the bay do something that lights don't do. You're not drunk. You've checked.
Where: Where? / Show me.
>> Plane: That's a plane. / That's the airport.
>> Saw: I saw it too. / It's back.
Drunk: How many have you had? / Breathe on me.
Tell: Who else have you told? / Call somebody.

lotto adult
Your numbers came up. The ones you've played for eleven years. You didn't buy the ticket this week.
No: No. / You're kidding.
>> Much: How much? / What would it have been?
>> Tell: Does your wife know? / Who've you told?
Dog: So near. / Play them again.
Laugh: I'm sorry, that's funny. / That's the worst thing I've ever heard.

parking_spot
You're standing in a parking space, holding it for somebody who's 'around the corner', and cars keep coming.
Legal: You can't do that. / That's not a thing.
>> Price: Twenty and it's mine. / What's it worth to you?
>> Stay: Don't let them have it. / Hold the line.
Who: Who's it for? / How long have you been standing there?
Lie: Lie down in it. / Put a chair in it.

wedding_guest
You've got a wedding in an hour, and you've just spilled something down the front of yourself.
What: What is that? / Is that blood?
>> Hide: Do up the jacket. / Hold something over it.
>> Match: Do the other side. / Now it's a pattern.
Whose: Whose wedding? / Not yours, is it?
Skip: Don't go. / Send a card.

vote
You're running for something very small, with all your heart, and you've got eleven days left and nine votes.
What: Running for what? / Of what?
>> Vote: You've got my vote. / Ten. Now you've got ten.
>> Bribe: What do I get? / I can be bought.
Who: Who's the other guy? / Who are you up against?
Why: Why bother? / What for?

yard_gnome
Somebody's stolen a thing off your front steps. It was ugly. You want it back.
What: What was it? / How ugly?
>> Seen: I might've seen it. / There's one on Greenwich.
>> Better: They did you a favor. / You're better off.
Who: Who'd take it? / You've got a suspect.
Camera: Got a camera? / Check the footage.

audition
You've got one line in a play. One. You keep saying it wrong.
Say: Say it. / Let me hear it.
>> Bad: Again, but mean it. / No.
>> Good: That was good. / I'd pay for that.
What: What's the play? / Who are you in it?
Line: It's one line. / What's to get wrong?

hangover adult
You had a night. You're not sure where your left shoe has been, but it's come home different.
Remember: What do you remember? / Start from the beginning.
>> Worse: It gets worse, doesn't it? / And then what?
>> Water: Drink some water. / Eat something fried.
Shoe: What's on the shoe? / That's not your shoe.
Never: Never again, right? / See you Friday.

landline_scam
A man on the phone told you your computer had a virus. You gave him the number of your card. You've just told your son.
Bank: Call the bank. / Freeze the card.
>> Done: Did you? / Do it now. I'll wait.
>> Son: What'd your son say? / He's yelling?
Him: What'd he sound like? / Did he have a name?
How: How'd you fall for that? / Everybody knows that one.

chess_man
You've just lost at chess to a nine-year-old, in the park, in front of people.
How: How? / In how many moves?
>> Again: Play him again. / Best of three.
>> Cheat: He cheated. / It was the kid's father.
Nine: Nine years old. / Did he need a booster seat?
Quit: Take up checkers. / Burn the board.

flat_tire
Your bicycle's got a flat, it's your third this week, and it's the same nail. You can tell.
Same: The same nail? / How would you know?
>> Keep: You keep the nails? / Show me.
>> Who: Somebody's doing it. / You've got an enemy.
Fix: Got a patch? / I've got tape.
Walk: Leave it. / Walk it home.

art_buy
You've just seen a white canvas with nothing on it sell for more than your house would, if you had a house.
White: Just white? / Nothing at all?
>> Make: I could do that. / Let's make one.
>> Deep: It's about space. / Maybe you didn't get it.
Who: Who bought it? / Who's got that money?
House: You don't have a house. / Nobody's got a house.
"""

LEAVE_WORDS = ["Go", "Later", "Bye", "Leave", "Enough"]


def read():
    out = []
    for block in ROWS.strip().split("\n\n"):
        first, about, *rest = block.splitlines()
        name, *flags = first.split()
        t = {"id": name, "about": about, "hints": [], "flags": [f for f in flags if "=" not in f], "when": next((f[5:] for f in flags if f.startswith("when=")), None)}
        i = j = 0
        for row in rest:
            deep = row.startswith(">> ")
            word, _, said = row.removeprefix(">> ").partition(": ")
            i, j = (i, j + 1) if deep else (i + 1, 0)
            t["hints"].append((f"{i}.{j}" if deep else f"{i}", word, [s.strip() for s in said.split(" / ")]))
        out.append(t)
    return out


TOPICS = read()
