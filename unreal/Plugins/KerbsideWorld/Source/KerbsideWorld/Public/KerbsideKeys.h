#pragma once

#include "CoreMinimal.h"

/**
 * Every key there is, by what you are doing: the one list. The help card draws it (AKerbsideHUD), the phone's
 * settings show it (server/live/keys.mjs reads this very file), and tests/live_keys.test.mjs fails when a key is
 * read in this plugin that is not here. Keep each row on one line, as it is:
 *   { when, the key as it is said, what it does, the engine's names of it }
 */
struct FKerbsideKeyRow { const TCHAR* When; const TCHAR* Key; const TCHAR* Does; const TCHAR* Reads; };

inline const FKerbsideKeyRow KerbsideKeyRows[] = {
    { TEXT("On foot"), TEXT("W A S D"), TEXT("walk the way you look; get up from a seat"), TEXT("W A S D") },
    { TEXT("On foot"), TEXT("Arrows"), TEXT("walk and turn; Down turns you round"), TEXT("Up Down Left Right") },
    { TEXT("On foot"), TEXT("Mouse, wheel"), TEXT("look round; nearer or further"), TEXT("MouseX MouseY MouseScrollUp MouseScrollDown") },
    { TEXT("On foot"), TEXT("Shift (hold)"), TEXT("run"), TEXT("LeftShift RightShift") },
    { TEXT("On foot"), TEXT("Space"), TEXT("jump; at a fence, a wall, a bin or a car: climb it"), TEXT("SpaceBar") },
    { TEXT("On foot"), TEXT("Enter"), TEXT("use a door, a car, a bus, a bicycle or a ball game"), TEXT("Enter") },
    { TEXT("On foot"), TEXT("Click"), TEXT("use what the dot is on: a door, a seat, somebody"), TEXT("LeftMouseButton") },
    { TEXT("On foot"), TEXT("Click (hold)"), TEXT("a pointer while you hold; let go on what you want"), TEXT("LeftMouseButton") },
    { TEXT("On foot"), TEXT("R"), TEXT("do what the line says: eat, drink, work, sell"), TEXT("R") },
    { TEXT("On foot"), TEXT("F"), TEXT("see through your own eyes, or from behind"), TEXT("F") },
    { TEXT("On foot"), TEXT("1 to 6"), TEXT("pick an answer (or the arrows, then Enter)"), TEXT("One Two Three Four Five Six") },
    { TEXT("On foot"), TEXT("Esc"), TEXT("leave what you are asked; else the pointer stays out"), TEXT("Escape") },
    { TEXT("On foot"), TEXT("? or /"), TEXT("this card"), TEXT("Slash") },
    { TEXT("Driving"), TEXT("W S"), TEXT("go; brake, then back up"), TEXT("W S Up Down") },
    { TEXT("Driving"), TEXT("A D"), TEXT("steer (the arrows drive too)"), TEXT("A D Left Right") },
    { TEXT("Driving"), TEXT("Space"), TEXT("handbrake"), TEXT("SpaceBar") },
    { TEXT("Driving"), TEXT("Enter"), TEXT("get out"), TEXT("Enter") },
    { TEXT("Driving"), TEXT("Esc"), TEXT("the pointer stays out (or hold the click for it)"), TEXT("Escape") },
    { TEXT("On a bicycle"), TEXT("W S"), TEXT("pedal; brake, then roll back"), TEXT("W S Up Down") },
    { TEXT("On a bicycle"), TEXT("A D"), TEXT("steer"), TEXT("A D Left Right") },
    { TEXT("On a bicycle"), TEXT("Enter"), TEXT("get off"), TEXT("Enter") },
    { TEXT("In a shop"), TEXT("Click"), TEXT("take what you look at"), TEXT("LeftMouseButton") },
    { TEXT("In a shop"), TEXT("Arrows"), TEXT("through the list; Left and Right take one off or add one"), TEXT("Up Down Left Right W A S D PageUp PageDown") },
    { TEXT("In a shop"), TEXT("R"), TEXT("at the counter: ask for a job, start or end a shift"), TEXT("R") },
    { TEXT("At work"), TEXT("R"), TEXT("do the job at the gold arrow: hold it, or tap in time"), TEXT("R") },
    { TEXT("At work"), TEXT("Mouse"), TEXT("point while you hold R, to clean a window"), TEXT("") },
    { TEXT("At work"), TEXT("1 to 9"), TEXT("in a kitchen: do that step; or click it"), TEXT("One Two Three Four Five Six Seven Eight Nine") },
    { TEXT("At work"), TEXT("Space, Tab"), TEXT("in a kitchen: serve the plate; go to the next order"), TEXT("SpaceBar Enter Tab") },
    { TEXT("At work"), TEXT("B, Esc"), TEXT("in a kitchen: bin what is burnt; end your shift"), TEXT("B Escape") },
    { TEXT("Basketball"), TEXT("Enter, Esc"), TEXT("join a game; leave it"), TEXT("Enter Escape") },
    { TEXT("Basketball"), TEXT("W A S D"), TEXT("move; Shift (hold) runs"), TEXT("W A S D LeftShift RightShift") },
    { TEXT("Basketball"), TEXT("Q"), TEXT("shoot: hold, let go in the green"), TEXT("Q") },
    { TEXT("Basketball"), TEXT("Space"), TEXT("jump: shoot, block, take the rebound"), TEXT("SpaceBar") },
    { TEXT("Basketball"), TEXT("E"), TEXT("pass; without the ball, ask for it"), TEXT("E") },
    { TEXT("Basketball"), TEXT("F"), TEXT("fake a shot"), TEXT("F") },
    { TEXT("Basketball"), TEXT("X"), TEXT("with the ball, change hands; defending, steal"), TEXT("X") },
    { TEXT("Fighting"), TEXT("X"), TEXT("punch, or swing what you hold"), TEXT("X") },
    { TEXT("Fighting"), TEXT("Q"), TEXT("tap: next weapon. Hold and let go: throw"), TEXT("Q") },
    { TEXT("Fighting"), TEXT("Right mouse"), TEXT("aim the pistol; click shoots"), TEXT("RightMouseButton LeftMouseButton") },
    { TEXT("Fighting"), TEXT("R"), TEXT("reload, or knock the glass out of a frame"), TEXT("R") },
    { TEXT("Fighting"), TEXT("Space (hold)"), TEXT("work a lock; Enter gives up"), TEXT("SpaceBar Enter") },
    { TEXT("Phone"), TEXT("T"), TEXT("take it out, put it away"), TEXT("T") },
    { TEXT("Phone"), TEXT("Click, wheel"), TEXT("press a button; scroll"), TEXT("LeftMouseButton MouseScrollUp MouseScrollDown") },
    { TEXT("Phone"), TEXT("Letters"), TEXT("search in Maps; Enter takes the first, Esc stops"), TEXT("BackSpace SpaceBar Enter Escape") },
    { TEXT("Phone"), TEXT("Esc"), TEXT("put it away"), TEXT("Escape") },
};
