# 211 · Hold the click for a pointer, options by themselves, eating under R, earnings on the screen

1 January 2027, from the owner's play test of 1.2.0.

## The mouse (`AKerbsideHUD::HoldPointer`, KerbsidePhone.cpp)

The mouse looks round. Held down for 0.6 s (a ring fills round the middle of the screen from 0.15 s on) the dot becomes an
arrow that goes where you move it, and the view stands still. Letting go presses what it is on, and the mouse looks round again.
A click shorter than 0.3 s does what the dot is on; it is read when the button comes up (`Tapped`), so holding never opens a door
first. Held longer than that and let go before the arrow: nothing.

The mouse is never really let go of while it is held: the arrow is drawn by the game and moved by what the mouse moves, since
changing the input mode in the middle of it would drop the keys you walk by. `Ray` says where either pointer points into the
street. Esc still brings the pointer out for good, and the phone has it as before. Aiming, the button is the trigger's.

## What you could say

Face somebody from within 2.3 m for 0.35 s, not faster than a walk, and what you could say fades in at the foot of the screen; turned
away for 0.9 s, or walked off, it fades out. It comes once for each time you face them. The city gets `ask_person` with
`auto: true` and shows nothing for somebody with nothing to say.

Black words on white, a strip to each line, the number before it light red and a little larger: "1: Insult them". Nothing else for
somebody in the street. A door, a car or a till also says what it is about, and has its way out ("Esc: Never mind").
One function draws all of them (`UKerbsideChoices::DrawLines`), the talk's own answers too.

## Eating and drinking (`server/live/play-eat.mjs`)

`R` does it, as it does every other thing you do with your hands, and the line on the screen says so: "R: Eat the sandwich".
First what you ordered and is ready, seated or standing. Then what is in your bag and eaten as it is, offered when your stamina is
under 60 or for a minute after you bought it; `R` with nothing else to do eats it at any time you are not full. Nothing is asked
in a pop-up any more, and sitting down brings no menu. It does you good when it is at the mouth (1.2 s into the captured move), with
the thing itself in your hand.

## Money that comes in

"+ ₡12.50" in green over the middle for a second, then gone. Bank and cash are counted together, so taking cash out is no earning.
Several within a second are one.

Pictures: `Kerbside.HoldClick <s> <x> <y>` holds the pointer out for a tour. Tests: `Kerbside.Choices`, `tests/live_eats.test.mjs`, `tests/live_asks.test.mjs`.
