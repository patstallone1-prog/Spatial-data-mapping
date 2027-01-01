// What an option reads as on the screen: what you do, in plain words ("Ask a favour", "Insult them"). The script keeps its own
// two-word names (npc-script.json), which the tests, the voices' lists and the saves go by; only what is shown changes.

const WORDS = {
  "Insult": "Insult them", "Apologize": "Say sorry", "Confirm": "Say yes", "Attack": "Attack them", "Rush them": "Hurry them up", "Ask name": "Ask their name",
  "Small talk": "Make small talk", "Threaten": "Threaten them", "Ask details": "Ask for more", "Ask cost": "Ask what it costs", "Listen": "Hear them out",
  "Running late": "Say you're late", "Demand more": "Demand more", "Accept": "Say yes", "Ask question": "Ask a question", "Check injuries": "Ask if they're hurt",
  "Shrug off": "Shrug it off", "Ask time": "Ask the time", "Ask directions": "Ask the way", "Ask where": "Ask where", "Cheer up": "Cheer them up", "Suggest moving": "Tell them to move",
  "Ask rent": "Ask about the rent", "Suggest quitting": "Tell them to quit", "Doubt them": "Say you doubt it", "Ask odds": "Ask the odds", "Ask news": "Ask what's new", "Refuse": "Say no",
  "Buy time": "Play for time", "Make excuse": "Make an excuse", "Rob": "Rob them", "Ask favor": "Ask a favor", "Ask price": "Ask the price", "Cooperate": "Do as they say", "Insist": "Keep asking",
  "Admit boredom": "Say you're bored", "Wrap up": "End the talk", "Offer company": "Offer to come along", "Scold them": "Tell them off", "Ask destination": "Ask where they're going",
  "Give directions": "Tell them the way", "Suggest phone": "Say: use your phone", "Guess wildly": "Take a wild guess", "Ask dish": "Ask about the dish", "Check health": "Ask if they're okay",
  "Suggest refund": "Say: get a refund", "Mock choice": "Mock their choice", "Mock name": "Mock the name", "Joke": "Make a joke", "Mock view": "Mock the view", "Ask game": "Ask about the game",
  "Ask winner": "Ask who wins", "Suggest rules": "Suggest some rules", "Ask parents": "Ask about the parents", "Give money": "Give them money", "Ask repayment": "Ask for it back",
  "Doubt story": "Doubt their story", "Refuse rudely": "Say no, rudely", "Downplay it": "Play it down", "Accuse snooping": "Accuse them of snooping", "Suggest confronting": "Say: face them",
  "Ask reason": "Ask the reason", "Answer honestly": "Tell the truth", "Refuse answer": "Don't answer", "Ask safety": "Ask if it's safe", "Ask food": "Ask about the food",
  "Suggest fighting": "Say: fight them", "Offer couch": "Offer your couch", "Threaten landlord": "Threaten the landlord", "Ask plans": "Ask their plans", "Suggest excuse": "Suggest an excuse",
  "Offer swap": "Offer to swap", "Urge call": "Say: just call", "Ask pay": "Ask what it pays", "Suggest hiding": "Say: hide", "Suggest honesty": "Say: be honest", "Suggest arson": "Say: burn it down",
  "Ask noise": "Ask about the noise", "Suggest scrapping": "Say: scrap it", "Offer drumming": "Offer to drum", "Prove skill": "Prove you can", "Drop drummer": "Say: drop the drummer",
  "Ask winnings": "Ask what they won", "Ask wife": "Ask about the wife", "Laugh": "Laugh at it", "Promise vote": "Promise your vote", "Ask bribe": "Ask for a bribe", "Ask rival": "Ask about the rival",
  "Dismiss them": "Wave them off", "Ask gnome": "Ask about the gnome", "Offer tip": "Offer a tip", "Mock gnome": "Mock the gnome", "Ask suspects": "Ask who did it", "Suggest camera": "Say: get a camera",
  "Criticize": "Criticize them", "Suggest bank": "Say: ask the bank", "Urge hurry": "Say: hurry", "Ask son": "Ask about the son", "Ask caller": "Ask who called", "Suggest rematch": "Say: play again",
  "Claim cheating": "Say they cheated", "Mock loss": "Mock the loss", "Question art": "Ask if it's art", "Belittle art": "Mock the art", "Defend art": "Defend the art", "Ask buyer": "Ask who buys it",
  "Mock ambition": "Mock their dream", "Share worry": "Say you worry too", "Ask delay": "Ask how long", "Admit nerves": "Say you're nervous", "Ask hours": "Ask the hours", "Ask rules": "Ask the rules",
  "Ask uniform": "Ask about the uniform", "Swap shifts": "Offer to swap shifts", "Blame bus": "Blame the bus", "Ask party": "Ask about the party", "Decline": "Say no", "Ask back": "Ask them back",
  "Ask quiet": "Ask for quiet", "Promise rent": "Promise the rent", "Report problem": "Report a problem", "Agree": "Agree with them", "Ask money": "Ask for money", "Call sick": "Call in sick",
  "Threaten quitting": "Threaten to quit", "Offer confession": "Offer to confess", "Postpone": "Put it off", "Threaten firing": "Threaten to fire them", "Compliment": "Compliment them", "Tease": "Tease them",
  "Ask job": "Ask for a job", "Explain": "Explain it", "See menu": "See the menu", "See goods": "See what they sell", "Ask help": "Ask for help", "Ask traffic": "Ask about the traffic",
  "Prove income": "Prove your income", "Haggle": "Haggle", "Argue": "Argue", "Plead innocence": "Say you didn't do it", "Taunt": "Taunt them", "Stall": "Play for time", "Ask lawyer": "Ask for a lawyer",
  "Ask charge": "Ask what for", "Flatter": "Flatter them", "Ask damage": "Ask about the damage", "Offer cash": "Offer cash", "Refuse blame": "Say it wasn't you", "Thank doctor": "Thank the doctor",
  "Ask ride": "Ask for a ride", "Carry this": "Ask them to carry it", "Wait here": "Ask them to wait", "Step aside": "Tell them to step aside",
  "Ask health": "Ask how you are", "Refuse advice": "Ignore the advice", "Ask condition": "Ask how bad it is", "Deny involvement": "Say you weren't there", "Cheer on": "Cheer them on", "Tell joke": "Tell a joke",
};
const TALK = { lottery: "the lottery", neighbors: "the neighbors", weekend: "the weekend", rent: "the rent", fog: "the fog" };

//: ``word`` of the script as it is shown.
export function shown(word) {
  if (typeof word !== "string") return word;
  const of = /^Talk ([a-z]+)$/.exec(word); return of ? `Talk about ${TALK[of[1]] || of[1]}` : WORDS[word] || word;
}
export { WORDS };
