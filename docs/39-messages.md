# 39 · Messages: the communication layer (2026-11-13)

Every conversation in the city goes through one layer, so later kinds of messages are new
threads rather than new systems.

## Where it lives

- **World:** `docs/city/messages.mjs`.
  - A thread has members (a list of players, or everyone) and messages.
  - A message may carry choices. Each member answers a choice once. A choice can only run world actions from a short allow-list:
    - `vote`, `pay_bill`, `contest`, `add_friend`;
    - lawyer questions, jury replies, asking the cab to wait.
  - NPC and system text comes from `rules.json` `messages`, never from a client. A player can write only plain text (at most 500 characters) in player and NPC threads.
- **Hooks:** `installMessages()` wraps the world's methods that "speak", so the rest of the world does not know messages exist. It wraps:
  - `step`;
  - `cmd_hire_lawyer` and `decide`;
  - `cmd_propose` and `tally`;
  - `lawyerPrice` (rapport takes up to 15% off).
- **Screen:** `docs/city/messages-panel.mjs`.
  - A narrow **Messages** tab sits on the left edge, half-way down. That part of the edge is empty, so it covers no button, and it moves clear of the map's controls when they are open.
  - It shows the unread count.
  - It opens into a panel on top of everything, and closes with × or Esc. Typing in it never moves the walker.
  - A new message while the panel is shut shows as a notice.

## The three tabs

| Tab | Threads |
|---|---|
| **Players** | Direct messages. Groups of friends that you make, add to and leave. The **neighbours' group**: everyone whose home is in the same neighbourhood, joined and left automatically. The **Kerbside council**: everyone in the city. |
| **NPC** | **Lawyer:** taken on with odds, two updates chosen by how the evidence looks, the day before, the hour before, then the verdict. Each case together and each thank-you builds rapport, which brings a warmer hello and up to 15% off. **Boss:** from the first day of a job: a welcome, shift reminders, a note after a late start, promotions and milestones of hours; **Former boss** after the job ends. (There were interviews until [150](150-portal-jobs.md).) **Cab driver:** on the way, at the kerb, and about to leave; asked once, the driver waits a minute more. **Landlord:** the day the rent falls due. **Buyers of stolen things:** [176](176-words-deeds-known-faces.md), which also has the table of who may write, when and how often. |
| **System** | **City Hall:** each measure, with Vote yes / Vote no in the message, and the result. **Notices:** fines and bills you can pay or contest from the message, late penalties, summonses, court decisions, and **jury duty**. |

## Jury duty

Rebuilt 2026-11-22: see [58 · Trials by jury](58-trials.md).

- A summons goes only to someone in the city now, and the case is open at once, for six real hours.
- At most one in fourteen real days (it had been thirty game days: a day and a half).
- "Go to the case" opens the trial as a conversation: the judge, the prosecutor, witnesses, the
  defence and the accused, with each exhibit a link that opens as a picture. You ask what you
  wish, then vote. The judge affirms the verdict and passes sentence. Jurors are paid $15.

## Adding a new kind of message

1. Open a thread with `openThread(id, () => ({ tab, kind, name, tag, members }))`.
2. Add text with `post(thread, { from, name, tag, text, choices })`.
3. Put the words in `rules.json` `messages`.
4. If a choice needs to do something, add a `mail_<act>` method and put its name in `CHOICE_ACTS`.

## Known limits

- **Privacy in a party.** A party shares one world. The host sends the whole world to every member, so a direct message is private in the panel but not on the wire. This is the same as balances and records today. Real privacy needs the server-side world.
- **Lawyer timing.** Clock scale is 1, so a court date 2–14 days out means the lawyer's updates arrive over days.
