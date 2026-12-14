// Names by heritage and sex (docs/127): a household's surname and its members' first names as the
// people of San Francisco's neighbourhoods have them, so a Russian Hill family of Chinese heritage
// is not a "Garcia" and the Marina's are not all "Alex". Short common lists, drawn evenly; a name
// is never a claim about anyone real.
//
// Heritages are wardrobe.mjs SF_HERITAGE's. ``mixed`` draws from all of them.

const F = "f", M = "m";

//: First names: {heritage: {f: [...], m: [...]}}.
export const FIRST_BY = {
  white: {
    f: ["Emma", "Olivia", "Sarah", "Katie", "Lauren", "Megan", "Hannah", "Claire", "Lucy", "Grace", "Anna", "Molly", "Julia", "Erin", "Rachel", "Abby"],
    m: ["James", "Michael", "Ryan", "Matt", "Chris", "Daniel", "Ben", "Will", "Tom", "Jack", "Andrew", "Kevin", "Sam", "Nick", "Patrick", "Theo"],
  },
  east_asian: {
    f: ["Mei", "Wei", "Hana", "Yuki", "Jenny", "Grace", "Ling", "Amy", "Joyce", "Min-ji", "Emily", "Fiona", "Xin", "Aiko", "Cindy", "Vivian"],
    m: ["Kevin", "Wei", "Jason", "Kenji", "Eric", "Ming", "Joon", "Andy", "Hiro", "David", "Brian", "Jun", "Tony", "Sung", "Henry", "Leo"],
  },
  southeast_asian: {
    f: ["Linh", "Maria", "Thao", "Joy", "Angelica", "Mai", "Kim", "Grace", "Lan", "Michelle", "Trinh", "Bea"],
    m: ["Minh", "Paolo", "Tuan", "Mark", "Bao", "Jose", "Huy", "Carlo", "Nam", "Rafael", "Long", "Joel"],
  },
  south_asian: {
    f: ["Priya", "Ananya", "Neha", "Divya", "Aisha", "Shreya", "Pooja", "Fatima", "Kavya", "Riya"],
    m: ["Ravi", "Arjun", "Rahul", "Vikram", "Omar", "Rohan", "Sanjay", "Imran", "Aditya", "Nikhil"],
  },
  hispanic: {
    f: ["Maria", "Sofia", "Ana", "Rosa", "Elena", "Gabriela", "Lucia", "Carmen", "Daniela", "Valeria", "Isabel", "Camila"],
    m: ["Luis", "Diego", "Carlos", "Jose", "Miguel", "Javier", "Marco", "Alejandro", "Daniel", "Mateo", "Andres", "Tomas"],
  },
  black: {
    f: ["Aaliyah", "Jasmine", "Imani", "Brianna", "Kayla", "Nia", "Danielle", "Maya", "Tiana", "Zora"],
    m: ["Jamal", "Marcus", "Andre", "Darius", "Malik", "Isaiah", "Terrence", "Jordan", "Elijah", "Chidi"],
  },
};
//: Surnames by heritage.
export const LAST_BY = {
  white: ["Smith", "Johnson", "Murphy", "Miller", "Davis", "Anderson", "Cohen", "Rossi", "O'Brien", "Walsh", "Fischer", "Baker", "Hughes", "Carter", "Sullivan", "Peterson"],
  east_asian: ["Chen", "Wong", "Lee", "Liu", "Wu", "Kim", "Park", "Li", "Zhang", "Huang", "Tanaka", "Lam", "Yamamoto", "Choi", "Ng", "Ho"],
  southeast_asian: ["Nguyen", "Tran", "Santos", "Reyes", "Pham", "Cruz", "Le", "Bautista", "Vo", "Garcia", "Dang", "Mendoza"],
  south_asian: ["Patel", "Singh", "Shah", "Kumar", "Gupta", "Khan", "Rao", "Iyer", "Mehta", "Reddy"],
  hispanic: ["Garcia", "Lopez", "Martinez", "Hernandez", "Ramirez", "Flores", "Gonzalez", "Torres", "Rivera", "Morales", "Ortiz", "Silva"],
  black: ["Johnson", "Williams", "Brown", "Jackson", "Harris", "Robinson", "Okafor", "Thompson", "Washington", "Davis", "Coleman", "Mensah"],
};
const HERITAGES = Object.keys(LAST_BY);
const at = (u, list) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
// (``mixed``, or none: the first half of the draw picks a heritage, the rest the name in it.)
const heritageFor = (u, heritage) => (FIRST_BY[heritage] ? [heritage, u] : [HERITAGES[Math.min(HERITAGES.length - 1, Math.floor(u * HERITAGES.length))], (u * HERITAGES.length) % 1]);

//: A first name for a draw ``u`` (0..1), sex "f"/"m" and heritage.
export function firstNameFor(u, sex, heritage) {
  const [h, v] = heritageFor(u, heritage);
  return at(v, FIRST_BY[h][sex === F ? F : M]);
}
//: A surname for a draw ``u`` and heritage.
export function surnameFor(u, heritage) {
  const [h, v] = heritageFor(u, heritage);
  return at(v, LAST_BY[h]);
}
export const SEXES = [F, M];
