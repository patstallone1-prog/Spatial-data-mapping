# Captured moves

177 moves, made by `tools/moves/build.py` from `tools/moves/takes.py` (do not edit). In Unreal a move is asked for by its id: `Walker->PlayAct(TEXT("ClimbUp"))`, once, or `HoldAct` for one that goes round; for two people, `UKerbsideMoves`. Metres are for a body 1.75 m tall; `goes` is how far it takes the body: to its left, up, ahead, and its turn in degrees (left is positive).

"In Unreal": in the pack `moves.bin`, which `tools/unreal/moves_setup.py` brings in once for every body; `file only`: not in the pack (the basketball court plays its own copies: tools/basketball/clips.py).

## On stairs

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `StairsUp` | walking up a flight of steps, a foot on each | 1 | 1.77 | goes round |  | stays | yes | cmu/13_35.bvh, 1.95-3.7 s |
| `StairsDown` | walking down a flight of steps, a foot on each | 1 | 1.97 | goes round |  | stays | yes | cmu/13_35.bvh, 7.5-9.48 s |
| `StairsLeap` | long strides up a flight of steps | 1 | 1.73 | goes round |  | stays | yes | cmu/83_34.bvh, 4.55-6.27 s |

## Blows

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `JabLeft` | a quick straight left to the face | 1 | 0.67 | lands 0.27 s | 0.98 m ahead, 1.39 m up, LeftHand | 0.08 / 0 / 0.19 / 0 | yes | accad/Male2_bvh/Male2_E1_JabLeft.bvh, 0.87-1.52 s |
| `JabRight` | a quick straight right to the face | 1 | 0.70 | lands 0.27 s | 0.96 m ahead, 1.41 m up, RightHand | -0.06 / 0 / 0.22 / 0 | yes | accad/Male2_bvh/Male2_E2_JabRight.bvh, 0.53-1.22 s |
| `CrossLeft` | a hard straight left, the shoulder behind it | 1 | 1.40 | lands 0.30 s | 0.92 m ahead, 1.37 m up, LeftHand | stays | yes | accad/Male2_bvh/Male2_E3_CrossLeft.bvh, 0.47-1.85 s |
| `CrossRight` | a hard straight right, the shoulder behind it | 1 | 1.33 | lands 0.30 s | 0.99 m ahead, 1.40 m up, RightHand | -0.06 / 0 / -0.05 / 0 | yes | accad/Male2_bvh/Male2_E4_CrossRight.bvh, 0.37-1.69 s |
| `HookLeft` | a left hook round to the side of the jaw | 1 | 1.53 | lands 0.47 s | 0.71 m ahead, 1.22 m up, LeftHand | -0.08 / 0 / 0 / 0 | yes | accad/Male2_bvh/Male2_E5_HookLeft.bvh, 0.43-1.95 s |
| `HookRight` | a right hook round to the side of the jaw | 1 | 1.33 | lands 0.50 s | 0.86 m ahead, 1.39 m up, RightHand | -0.14 / 0 / 0.03 / 0 | yes | accad/Male2_bvh/Male2_E6_HookRight.bvh, 0.6-1.92 s |
| `UppercutLeft` | a left uppercut under the chin | 1 | 0.87 | lands 0.47 s | 0.72 m ahead, 1.47 m up, LeftHand | -0.06 / 0 / 0.27 / 0 | yes | accad/Male2_bvh/Male2_E7_UppercutLeft.bvh, 0.4-1.25 s |
| `UppercutRight` | a right uppercut under the chin | 1 | 0.83 | lands 0.40 s | 0.78 m ahead, 1.32 m up, RightHand | -0.1 / 0 / 0.42 / 0 | yes | accad/Male2_bvh/Male2_E8_UppercutRight.bvh, 0.17-0.99 s |
| `BodyHookLeft` | a left hook to the ribs | 1 | 1.57 | lands 0.50 s | 0.87 m ahead, 1.12 m up, LeftHand | -0.06 / 0 / -0.01 / 0 | yes | accad/Male2_bvh/Male2_E9_BodyHookLeft.bvh, 0.67-2.22 s |
| `BodyHookRight` | a right hook to the ribs | 1 | 1.33 | lands 0.50 s | 0.88 m ahead, 1.18 m up, RightHand | stays | yes | accad/Male2_bvh/Male2_E10_BodyHookRight.bvh, 0.23-1.55 s |
| `BodyCrossRight` | a hard right to the stomach | 1 | 1.27 | lands 0.33 s | 0.98 m ahead, 1.01 m up, RightHand | -0.07 / 0 / -0.05 / 0 | yes | accad/Male2_bvh/Male2_E14_BodyCrossRight.bvh, 0.67-1.92 s |
| `BodyJabLeft` | a quick left to the stomach | 1 | 0.87 | lands 0.23 s | 0.89 m ahead, 1.07 m up, LeftHand | 0.05 / 0 / 0.23 / 0 | yes | accad/Male2_bvh/Male2_E16_BodyJabLeft.bvh, 0.43-1.29 s |
| `BodyJabRight` | a quick right to the stomach | 1 | 0.80 | lands 0.30 s | 1.02 m ahead, 1.09 m up, RightHand | -0.1 / 0 / 0.28 / 0 | yes | accad/Male2_bvh/Male2_E15_BodyJabRight.bvh, 0.47-1.25 s |
| `BackfistRight` | the back of the right fist to the side of the face | 1 | 0.87 | lands 0.43 s | 0.85 m ahead, 1.54 m up, RightHand | -0.01 / 0 / 0.45 / 0 | yes | accad/Male2_bvh/Male2_E12_BackfistRight.bvh, 0.47-1.32 s |
| `FrontKick` | a snapped front kick | 1 | 0.83 | lands 0.37 s | 1.22 m ahead, 1.17 m up, RightFoot | -0.05 / 0 / 0.26 / 0 | yes | accad/Male2_bvh/Male2_G2_FrontKick.bvh, 0.4-1.22 s |
| `PushKickLeft` | a left foot planted on the stomach and pushed | 1 | 0.97 | lands 0.33 s | 1.18 m ahead, 0.91 m up, LeftFoot | -0.08 / 0 / 0.35 / 0 | yes | accad/Male2_bvh/Male2_G17_PushKickLeft.bvh, 2.53-3.49 s |
| `PushKickRight` | a right foot planted on the stomach and pushed | 1 | 1.30 | lands 0.73 s | 1.68 m ahead, 0.93 m up, RightFoot | -0.06 / 0 / 0.76 / 0 | yes | accad/Male2_bvh/Male2_G18_PushKickRight.bvh, 0.17-1.45 s |
| `RoundKickLeft` | a left kick swung round to the ribs | 1 | 1.50 | lands 0.50 s | 1.20 m ahead, 1.00 m up, LeftFoot | -0.06 / 0 / -0.01 / 0 | yes | accad/Male2_bvh/Male2_G14_RoundhouseBodyLeft.bvh, 0.07-1.55 s |
| `RoundKickRight` | a right kick swung round to the ribs | 1 | 1.30 | lands 0.50 s | 1.20 m ahead, 1.13 m up, RightFoot | 0.1 / 0 / 0.02 / 0 | yes | accad/Male2_bvh/Male2_G15_RoundhouseBodyRight.bvh, 0.13-1.42 s |
| `Shove` | both palms to the chest, the arms straight | 1 | 1.50 | lands 0.33 s | 0.67 m ahead, 1.34 m up, RightHand | stays | yes | kimodo/ShoveTwoHands~1.npz, 0.05-2.15 s |
| `ShoveOff` | both hands to the chest: get off | 1 | 1.47 | lands 0.33 s | 0.57 m ahead, 1.43 m up, RightHand | stays | yes | kimodo/ShoveTwoHands~2.npz, 0.05-2.1 s |
| `ToolSwing` | what is in the right hand, swung round | 1 | 1.30 | lands 0.47 s | 0.96 m ahead, 1.61 m up, RightHand | stays | yes | take:SwingHeld~1, 0-1.3 s |

## Guard and small steps

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `Guard` | stood ready to fight, fists up, on the balls of the feet | 1 | 1.57 | goes round |  | stays | yes | accad/Male2_bvh/Male2_E8_Bounce.bvh, 1.2-3.6 s |
| `GuardUp` | from standing into a guard | 1 | 1.13 |  |  | -0.08 / 0 / -0.25 / 55.36 | yes | accad/Male2_bvh/Male2_D1_StandToReady.bvh, 0.35-1.5 s |
| `GuardDown` | the guard let down, back to standing | 1 | 1.67 |  |  | 0.04 / 0 / -0.17 / -61.35 | yes | accad/Male2_bvh/Male2_D4_ReadyToRelax.bvh, 1.35-3 s |
| `GuardStep` | a quick step forward with the guard up | 1 | 0.80 |  |  | -0.77 / 0 / 1.16 / 0 | yes | accad/Male2_bvh/Male2_E4_QuickAdvance.bvh, 1.1-1.9 s |
| `GuardBack` | a quick step back with the guard up | 1 | 0.97 |  |  | 0.71 / 0 / -1.06 / 0 | yes | accad/Male2_bvh/Male2_E6_QuickRetreat.bvh, 2.05-3 s |
| `Taunt` | come on then: a taunt out of the guard | 1 | 2.20 |  |  | -0.11 / 0 / 0.24 / 0 | yes | accad/Male2_bvh/Male2_D11_ReadyToTaunt1ToReady.bvh, 0.4-2.6 s |

## Blocks

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `BlockHighLeft` | the left arm thrown up over the head | 1 | 1.37 | at its height 0.43 s | 0.36 m ahead, 1.64 m up, LeftForeArm | stays | yes | accad/Male2_bvh/Male2_E11_BlockLeftHigh.bvh, 0.48-1.85 s |
| `BlockHighRight` | the right arm thrown up over the head | 1 | 1.37 | at its height 0.43 s | 0.28 m ahead, 1.68 m up, RightForeArm | 0.03 / 0 / -0.07 / 0 | yes | accad/Male2_bvh/Male2_E13_BlockRightHigh.bvh, 0.31-1.68 s |
| `BlockLeft` | a blow knocked aside with the left forearm | 1 | 1.37 | at its height 0.43 s | 0.39 m ahead, 1.20 m up, LeftForeArm | stays | yes | accad/Male2_bvh/Male2_E15_BlockLeftMiddle.bvh, 0.45-1.82 s |
| `BlockRight` | a blow knocked aside with the right forearm | 1 | 1.37 | at its height 0.43 s | 0.59 m ahead, 1.43 m up, RightForeArm | 0.02 / 0 / -0.07 / 0 | yes | accad/Male2_bvh/Male2_E16_BlockRightMiddle.bvh, 0.48-1.85 s |
| `BlockLowLeft` | a low blow or a kick swept down with the left arm | 1 | 1.37 | at its height 0.43 s | 0.23 m ahead, 1.04 m up, LeftForeArm | stays | yes | accad/Male2_bvh/Male2_E12_BlockLeftLow.bvh, 0.43-1.8 s |
| `BlockLowRight` | a low blow or a kick swept down with the right arm | 1 | 1.37 | at its height 0.43 s | 0.16 m ahead, 1.00 m up, RightForeArm | stays | yes | accad/Male2_bvh/Male2_E14_BlockRightLow.bvh, 0.66-2.03 s |

## Dodges

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `DodgeLeft` | the head slipped to their left | 1 | 1.40 | at its height 0.47 s |  | stays | yes | accad/Male2_bvh/Male2_E19_DodgeLeft.bvh, 0.48-1.88 s |
| `DodgeRight` | the head slipped to their right | 1 | 1.40 | at its height 0.47 s |  | stays | yes | accad/Male2_bvh/Male2_E20_DodgeRight.bvh, 0.48-1.88 s |
| `DuckLeft` | ducked under to their left | 1 | 1.40 | at its height 0.43 s |  | 0.54 / 0 / 0.34 / 0 | yes | accad/Male2_bvh/Male2_E21_DuckLeft.bvh, 0.65-2.05 s |
| `DuckRight` | ducked under to their right | 1 | 1.40 | at its height 0.47 s |  | -0.67 / 0 / 0.12 / 0 | yes | accad/Male2_bvh/Male2_E22_DuckRight.bvh, 0.25-1.65 s |
| `LeapBack` | back out of reach, two quick steps | 1 | 1.10 |  |  | 0.43 / 0 / -1.5 / 0 | yes | accad/Male2_bvh/Male2_C6_StandToRunBackwards.bvh, 3.3-4.4 s |

## Being hit

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `HitHeadBack` | the head knocked back | 1 | 1.03 |  |  | stays | yes | take:HitHead~3, 0.07-1.8 s |
| `HitHeadLeft` | the head knocked back and to their left | 1 | 0.97 |  |  | stays | yes | take:HitHead~1, 0.07-1.6 s |
| `HitHeadRight` | the head knocked back and to their right | 1 | 1.07 |  |  | stays | yes | take:HitHead~2, 0.1-1.9 s |
| `HitBelly` | folded over a blow to the stomach | 1 | 1.07 |  |  | stays | yes | take:HitChest~3, 0.1-1.9 s |
| `HitBellyRight` | folded over and to their right | 1 | 1.00 |  |  | stays | yes | take:HitChest~4, 0.1-1.7 s |
| `HitBelly2` | folded over, slower to straighten | 1 | 1.00 |  |  | stays | yes | take:HitChest~2, 0.2-1.9 s |
| `Reel` | sent reeling back and to their left | 1 | 1.40 |  |  | 0 / 0 / -0.06 / 0 | yes | take:Knockback~1, 0-1.95 s |
| `ReelBack` | sent back a step | 1 | 1.00 |  |  | 0.07 / 0 / -0.17 / 0 | yes | take:Knockback~2, 0-1.3 s |
| `Shoved` | stumbling backwards and catching themselves | 1 | 1.60 |  |  | -0.04 / 0 / -1.56 / 0 | yes | accad/Male2_bvh/Male2_C8_RunBackwardsToStand.bvh, 1.05-2.65 s |
| `HitFromBehind` | struck from behind: a lurch forwards, the arms flung up, and caught again | 1 | 1.73 |  |  | 0.28 / 0 / -0.64 / 0 | yes | take:Stumble~2, 0.2-2.2 s |
| `ShovedStep` | pushed, the arms flung out in front, a step back | 1 | 1.37 |  |  | stays | yes | kimodo/ShovedBack~1.npz, 0.12-1.75 s |
| `ShovedBack` | sent stumbling back, bent double, and upright again | 1 | 1.77 |  |  | 0.07 / 0 / -1.47 / 0 | yes | kimodo/ShovedBack~2.npz, 0.17-2.3 s |
| `HitUppercut` | the head thrown up and back, a step to catch it | 1 | 1.17 |  |  | -0.01 / 0 / -0.84 / 0 | yes | kimodo/HitUppercut~1.npz, 0.17-1.5 s |
| `HitSideLeft` | struck on the left of the face, swayed far to the right | 1 | 0.97 |  |  | -0.36 / 0 / -0.03 / 0 | yes | kimodo/HitSideLeft~1.npz, 0.33-1.5 s |
| `HitSideRight` | struck on the right of the face, swayed to the left | 1 | 1.00 |  |  | 0.78 / 0 / -0.46 / 0 | yes | kimodo/HitSideRight~1.npz, 0.2-1.4 s |
| `Cower` | backing off with the arms up over the face | 1 | 2.60 |  |  | -0.22 / 0 / -0.46 / 0 | yes | cmu/76_03.bvh, 3-5.6 s |
| `Crouched` | down into a crouch, arms over the head | 1 | 1.80 |  |  | 0.57 / 0 / -0.33 / 0 | yes | cmu/76_03.bvh, 6.5-8.3 s |

## Going down

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `FallBack` | off their feet and flat on the back | 1 | 1.53 |  |  | 0.01 / 0 / -0.46 / 0 | yes | cmu/90_18.bvh, 0.55-2.1 s |
| `FallBackTurn` | turned round and down | 1 | 2.33 |  |  | -0.12 / 0 / -1.06 / 0 | yes | take:Fall~2, 0.05-2.85 s |
| `FallDown` | crumpling down forwards | 1 | 1.63 |  |  | 0.19 / 0 / 0.9 / 0 | yes | take:Fall~3, 0-1.8 s |

## Getting up

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `GetUpBack` | up from lying on the back | 1 | 3.67 |  |  | 0.02 / 0 / 0.75 / 0 | yes | cmu/140_08.bvh, 1.3-5.9 s |
| `GetUpFront` | up from lying on the face | 1 | 3.27 |  |  | 0.11 / 0 / -0.95 / 0 | yes | cmu/140_01.bvh, 1.2-5.3 s |
| `GetUpSide` | up from lying on the side | 1 | 4.23 |  |  | -0.36 / 0 / 0.49 / 0 | yes | cmu/140_03.bvh, 1.3-6.6 s |

## Climbing, over and down

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `ClimbUp` | up on to a ledge about chest high, hands first, then a foot at a time | 1 | 2.70 |  |  | 0.02 / 0.77 / 0.89 / 0 | yes | cmu/01_02.bvh, 26.1-29.6 s |
| `ClimbUpQuick` | up on to a ledge with a hand hold over it | 1 | 2.00 |  |  | -0.02 / 0.41 / 0.38 / 0 | yes | cmu/01_04.bvh, 5.45-7.45 s |
| `ClimbUpTurn` | up on to the same ledge, turned side on | 1 | 2.47 |  |  | -0.02 / 0.79 / 0.88 / -67.25 | yes | cmu/01_02.bvh, 3.3-6.5 s |
| `ClimbDown` | down off the ledge backwards, a foot at a time | 1 | 2.33 |  |  | 0 / -0.84 / -0.8 / 0 | yes | cmu/01_02.bvh, 7.6-10.4 s |
| `ClimbOver` | a foot up on a low thing, over it and down the other side at a jump | 1 | 3.40 |  |  | 0.02 / -0 / 1.43 / 87.65 | yes | cmu/40_08.bvh, 9.6-13 s |
| `StepOver` | a leg swung over something knee to hip high, then the other | 1 | 2.20 |  |  | 0 / -0 / 1.29 / 0 | yes | cmu/40_08.bvh, 49.2-51.4 s |
| `JumpDown` | a jump down from a ledge, landed low | 1 | 3.10 |  |  | -0 / -0.66 / 1.74 / 58.89 | yes | cmu/82_03.bvh, 11.5-14.6 s |
| `JumpDownLight` | a jump down from a ledge, landed on the run | 1 | 2.00 |  |  | 0 / -0.66 / 1.39 / 0 | yes | cmu/82_02.bvh, 9.9-11.9 s |
| `Vault` | a hand on a low wall and over it | 1 | 2.03 |  |  | stays | yes | take:Vault~1, 0-2.05 s |
| `FenceClimb` | up a high fence hand over hand, a leg over the top, then the other | 1 | 2.50 |  |  | stays | yes | kimodo/FenceClimb~2.npz, 0.5-4.5 s |
| `FenceUp` | a jump at the wire, held by both hands, the feet drawn up and stood on | 1 | 1.50 |  |  | stays | yes | kimodo/FenceUp~1.npz, 0.3-1.8 s |
| `WallPullUp` | up a wall by the arms, a knee on the top, and stood up on it | 1 | 1.90 |  |  | stays | yes | kimodo/WallPullUp~1.npz, 0.95-3.6 s |
| `FenceVault` | both hands on a low fence, the legs drawn up and over it, and off at a walk | 1 | 1.13 |  |  | stays | yes | kimodo/VaultOver~2.npz, 0.8-2.15 s |
| `JumpCatch` | a leap with both hands up, and hung by them | 1 | 0.93 |  |  | stays | yes | kimodo/JumpCatch~1.npz, 0.08-1 s |
| `Land` | down on both feet, deep in the knees, and up | 1 | 0.93 |  |  | stays | yes | kimodo/Land~1.npz, 0.7-1.65 s |
| `LadderUp` | up a ladder | 1 | 13.45 |  |  |  | file only | cmu/14_35.bvh, 0-13.45 s |

## On to every kind of seat, on it, and up (KerbsideSeat)

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `SeatChairDown` | down on to an upright chair, hands on the thighs | 1 | 2.00 |  |  | 0.05 / 0 / -0.3 / 0 | yes | kimodo/SeatChair~3.npz, 1.9-4.3 s |
| `SeatChairSits` | sat on an upright chair, hands on the thighs | 1 | 5.03 | goes round |  | stays | yes | kimodo/SeatChair~3.npz, 4.5-7.05 s |
| `SeatChairUp` | up from an upright chair, hands on the thighs | 1 | 1.60 |  |  | -0 / 0 / 0.32 / 0 | yes | kimodo/SeatChair~3.npz, 7.5-9.4 s |
| `SeatChair2Down` | down on to an upright chair, a second way | 1 | 1.80 |  |  | 0.02 / 0 / -0.34 / 0 | yes | kimodo/SeatChair~2.npz, 2-4.15 s |
| `SeatChair2Sits` | sat on an upright chair, a second way | 1 | 5.03 | goes round |  | stays | yes | kimodo/SeatChair~2.npz, 4.5-7.05 s |
| `SeatChair2Up` | up from an upright chair, a second way | 1 | 1.53 |  |  | -0.02 / 0 / 0.32 / 0 | yes | kimodo/SeatChair~2.npz, 7.35-9.2 s |
| `SeatSofaDown` | down on to a sofa or an armchair, leant back in it | 1 | 2.03 |  |  | -0.04 / 0 / -0.35 / 0 | yes | kimodo/SeatBench~3.npz, 1.85-4.3 s |
| `SeatSofaSits` | sat on a sofa or an armchair, leant back in it | 1 | 4.97 | goes round |  | stays | yes | kimodo/SeatBench~3.npz, 4.55-7.05 s |
| `SeatSofaUp` | up from a sofa or an armchair, leant back in it | 1 | 1.30 |  |  | -0 / 0 / 0.32 / 0 | yes | kimodo/SeatBench~3.npz, 8.2-9.75 s |
| `SeatBenchDown` | down on to a bench, the hands beside on it | 1 | 1.87 |  |  | -0.02 / 0 / -0.35 / 0 | yes | kimodo/SeatBench~1.npz, 2.05-4.3 s |
| `SeatBenchSits` | sat on a bench, the hands beside on it | 1 | 4.23 | goes round |  | stays | yes | kimodo/SeatBench~1.npz, 4.9-7.05 s |
| `SeatBenchUp` | up from a bench, the hands beside on it | 1 | 1.50 |  |  | 0.06 / 0 / 0.36 / 0 | yes | kimodo/SeatBench~1.npz, 7.85-9.65 s |
| `SeatStoolDown` | down on to a high stool, a foot after the other on its rung | 1 | 1.37 |  |  | -0.05 / 0 / -0.22 / 0 | yes | kimodo/SeatStool~2.npz, 4.45-6.1 s |
| `SeatStoolSits` | sat on a high stool, a foot after the other on its rung | 1 | 1.77 | goes round |  | stays | yes | kimodo/SeatStool~2.npz, 6.15-7.05 s |
| `SeatStoolUp` | up from a high stool, a foot after the other on its rung | 1 | 1.50 |  |  | 0.06 / 0 / 0.5 / 0 | yes | kimodo/SeatStool~2.npz, 7.5-9.3 s |
| `SeatRightDown` | on to a chair at a table from its right: sat down facing out, then turned on the seat | 1 | 2.57 |  |  | -0 / 0 / -0.37 / 91.68 | yes | kimodo/SeatTurn~5.npz, 0.35-4.95 s |
| `SeatRightSits` | sat on a chair at a table | 1 | 3.90 | goes round |  | stays | yes | kimodo/SeatTurn~5.npz, 5.1-7.05 s |
| `SeatRightUp` | turned on the seat to its right, and up | 1 | 2.30 |  |  | -0.37 / 0 / -0.01 / -91.52 | yes | kimodo/SeatTurn~5.npz, 0.35-4.95 s |
| `SeatLeftDown` | on to a chair at a table from its left: sat down facing out, then turned on the seat | 1 | 2.57 |  |  | 0 / 0 / -0.37 / -91.68 | yes | kimodo/SeatTurn~5.npz, 0.35-4.95 s |
| `SeatLeftSits` | sat on a chair at a table | 1 | 3.90 | goes round |  | stays | yes | kimodo/SeatTurn~5.npz, 5.1-7.05 s |
| `SeatLeftUp` | turned on the seat to its left, and up | 1 | 2.30 |  |  | 0.37 / 0 / -0.01 / 91.52 | yes | kimodo/SeatTurn~5.npz, 0.35-4.95 s |

## Eating and drinking

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `EatStand` | a bite of what is in the right hand, standing | 1 | 2.87 | at the mouth 2.10-2.43 s |  | stays | yes | kimodo/EatStand~3.npz, 0-4 s |
| `DrinkStand` | a drink from what is in the right hand, standing | 1 | 2.73 | at the mouth 1.00-1.93 s |  | stays | yes | kimodo/DrinkStand~2.npz, 0.4-3.8 s |
| `SitEat` | a bite of what is in the right hand, sat on a chair | 1 | 2.73 | at the mouth 1.17-1.73 s |  | stays | yes | kimodo/SitEat~3.npz, 0.1-3.4 s |
| `SitDrink` | a drink from what is in the right hand, sat on a chair | 1 | 2.93 | at the mouth 0.47-2.03 s |  | stays | yes | kimodo/SitDrink~2.npz, 0.5-4 s |

## A jump, from standing and out of a run (KerbsideJump)

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `JumpStand` | a jump on the spot off both feet, the arms back and up | 1 | 1.37 |  |  | stays | yes | kimodo/JumpStand~1.npz, 3.13-4.5 s |
| `JumpLeft` | a leap out of a run off the left foot, down on the right and on | 1 | 1.20 |  |  | stays | yes | kimodo/JumpRun~1.npz, 2.41-3.6 s |
| `JumpRight` | a leap out of a run off the right foot, down on the left and on | 1 | 1.20 |  |  | stays | yes | kimodo/JumpRun~1.npz, 2.41-3.6 s |

## Sitting, standing, speaking

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `SitDown` | down on to a chair | 1 | 2.33 |  |  | stays | yes | take:SitDown~2, 0-2.35 s |
| `SitDownReach` | down on to a chair, a hand out behind for it | 1 | 1.67 |  |  | -0.01 / 0 / -0.37 / 0 | yes | cmu/143_18.bvh, 0.45-2.1 s |
| `StandUp` | up from a chair, hands on the knees | 1 | 2.00 |  |  | -0.09 / 0 / 0.41 / 0 | yes | cmu/114_04.bvh, 0.7-2.7 s |
| `StandUpSlow` | up from a chair, leaning well forward | 1 | 1.90 |  |  | -0.02 / 0 / 0.46 / 0 | yes | cmu/111_09.bvh, 2.2-4.1 s |
| `SitStill` | sat on a chair, hands on the knees | 1 | 0.97 | goes round |  | stays | yes | cmu/114_05.bvh, 0.1-1.3 s |
| `WitnessRises` | up from a chair, unhurried, and stood still | 1 | 2.10 |  |  | stays | yes | kimodo/WitnessRises~1.npz, 0.9-3 s |
| `WitnessSpeaks` | standing and speaking, one open hand and then the other | 1 | 5.80 |  |  | stays | yes | kimodo/WitnessSpeaks~1.npz, 1.2-7 s |
| `SpeakUp` | standing and speaking to a room, one hand explaining | 1 | 4.67 | goes round |  | stays | yes | cmu/80_14.bvh, 0.5-9 s |
| `Argue` | standing and arguing with both hands | 1 | 6.00 |  |  | stays | yes | cmu/80_48.bvh, 1.9-7.9 s |

## Basketball

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `BallShot` | a jump shot, both hands to the ball, the right follows through | 1 | 2.80 |  |  |  | file only | kimodo/JumpShot~3.npz, 0-2.8 s |
| `BallShotSet` | a set shot, feet on the ground | 1 | 2.67 |  |  |  | file only | kimodo/SetShot~1.npz, 0-2.67 s |
| `BallBlock` | a jump with both arms up to block a shot | 1 | 2.43 |  |  |  | file only | kimodo/Contest~3.npz, 0-2.43 s |
| `BallBlockOne` | a jump with one arm up to block a shot | 1 | 2.43 |  |  |  | file only | kimodo/Contest~2.npz, 0-2.43 s |
| `BallHandInFace` | up to a shooter, stopped low, a hand up in the face | 1 | 2.53 |  |  |  | file only | kimodo/Closeout~2.npz, 0-2.53 s |
| `BallSteal` | a swipe at the ball with the right hand | 1 | 2.03 |  |  |  | file only | kimodo/Steal~1.npz, 0-2.03 s |
| `BallStealLunge` | a lunge and a reach at the ball | 1 | 2.03 |  |  |  | file only | kimodo/Steal~3.npz, 0-2.03 s |
| `BallCall` | a hand up, asking for the ball | 1 | 2.80 |  |  |  | file only | kimodo/CallForBall~2.npz, 0-2.8 s |
| `BallCallHands` | both hands out in front, asking for the ball | 1 | 2.80 |  |  |  | file only | kimodo/CallForBall~1.npz, 0-2.8 s |
| `BallBoxOut` | wide and low, holding a man off with the back | 1 | 6.37 |  |  |  | file only | kimodo/BoxOut~1.npz, 0-6.37 s |
| `BallCheer` | a fist pumped and a jump, glad of a basket | 1 | 3.80 |  |  |  | file only | kimodo/BallCheer~1.npz, 0-3.8 s |
| `BallCheerClap` | both arms up and a clap over the head | 1 | 3.80 |  |  |  | file only | kimodo/BallCheer~2.npz, 0-3.8 s |
| `BallBlockRim` | straight up off two feet, one hand as high as it goes, and down | 1 | 3.07 |  |  |  | file only | kimodo/BallBlockRim~1.npz, 0-3.07 s |
| `BallRebound` | up with both hands for a rebound, and down with it | 1 | 0.83 |  |  |  | file only | ballplay/rebound/002_025pickle_rebound_9.pt, 0-0.83 s |
| `BallRebound2` | a second rebound, off a step | 1 | 1.18 |  |  |  | file only | ballplay/rebound/002_015pickle_rebound_007.pt, 0-1.18 s |
| `BallDefend` | a defender's slide from side to side | 1 | 1.43 |  |  |  | file only | cmu/102_27.bvh, 0-1.43 s |

## At a kitchen's worktop

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `CookChop` | chopping on a board at the waist, bent over it, the left hand holding what is cut | 1 | 1.67 | goes round |  | stays | yes | kimodo/CookBeat~3.npz, 1.9-4.9 s |
| `CookStir` | stirring a pan before them with the right hand | 1 | 3.03 | goes round |  | stays | yes | kimodo/CookRound~1.npz, 1-6.2 s |
| `CookStirLeft` | the same with the left hand | 1 | 3.03 | goes round |  | stays | yes | kimodo/CookRound~1.npz, 1-6.2 s |
| `CookReady` | both hands on a worktop, putting things straight, looking down | 1 | 2.97 | goes round |  | stays | yes | kimodo/CookLean~1.npz, 2.7-7 s |
| `CookPut` | a thing put down before them with the right hand | 1 | 1.47 |  |  | stays | yes | kimodo/CookPlate~3.npz, 1.15-3.35 s |
| `CookServe` | a plate set down before them with both hands | 1 | 1.60 |  |  | stays | yes | kimodo/CookGive~3.npz, 1.2-3.3 s |

## Police

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `CuffOn` | an officer behind somebody, both hands at their wrists | 1 | 2.73 |  |  | stays | yes | take:Cuffing~1, 0-2.75 s |
| `HandsBehind` | one hand, then the other, put behind the back and held there | 1 | 2.77 |  |  | stays | yes | kimodo/HandsBehind~1.npz, 0.12-2.9 s |
| `Cuffed` | stood with the hands behind the back | 1 | 1.10 | goes round |  | stays | yes | take:Cuffed~1, 0-3 s |
| `LeadAway` | A leads B along by the arm | 2 | 2.33 |  | B 0.18 m ahead, -0.66 m to A's left, turned -14° | -0.97 / 0 / 1.39 / 0 | yes | cmu/18_07.bvh + cmu/19_07.bvh, 0.05-2.4 s |

## Two: grabbing and pulling

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `PullArm` | A takes B by the arm and hauls; B leans back and holds on | 2 | 2.93 | hold from 0.53 s | B 0.43 m ahead, -1.20 m to A's left, turned 164° | 0.71 / 0 / -0.16 / 0 | yes | cmu/18_03.bvh + cmu/19_03.bvh, 0.15-3.1 s |
| `PullArm2` | the same, B gives way and is drawn along | 2 | 3.13 | hold from 0.43 s | B 0.47 m ahead, -1.14 m to A's left, turned 152° | 1.7 / 0 / -0.49 / 0 | yes | cmu/18_04.bvh + cmu/19_04.bvh, 0.15-3.3 s |

## Two: held and brought under

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `PullElbow` | A walks up behind, takes B by the elbow and drags them off backwards | 2 | 3.10 | hold from 0.90 s | B 1.35 m ahead, +0.27 m to A's left, turned 117° | 0.28 / 0 / -1.44 / 157.75 | yes | cmu/18_05.bvh + cmu/19_05.bvh, 0.5-3.6 s |
| `PullElbow2` | A takes B by the elbow from in front, B twists away and is held | 2 | 2.83 | hold from 0.53 s | B 0.46 m ahead, -0.99 m to A's left, turned -178° | 1.4 / 0 / -0.4 / 0 | yes | cmu/18_06.bvh + cmu/19_06.bvh, 0.45-3.3 s |
| `ShieldOver` | A bends over B with both arms round the back, B goes down under it | 2 | 2.90 | hold from 0.67 s | B -0.56 m ahead, -0.64 m to A's left, turned 32° | -0.79 / 0 / -0.55 / 0 | yes | cmu/23_11.bvh + cmu/22_11.bvh, 0.5-3.4 s |

## Two: helping

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `HelpUp` | B sits low; A bends, takes the hand and pulls them up | 2 | 3.70 | hold from 1.23 s | B 0.85 m ahead, -1.00 m to A's left, turned 100° | 0.18 / 0 / 1.46 / -139.99 | yes | cmu/22_01.bvh + cmu/23_01.bvh, 0.9-4.6 s |
| `HelpUp2` | the same, quicker | 2 | 3.10 | hold from 0.70 s | B 0.87 m ahead, -0.93 m to A's left, turned 106° | 0.11 / 0 / 1.54 / -216.2 | yes | cmu/23_02.bvh + cmu/22_02.bvh, 0.2-3.3 s |
| `Comfort` | A puts both hands on B's shoulders | 2 | 3.80 |  | B 1.05 m ahead, -0.12 m to A's left, turned 170° | -0.06 / 0 / 0.49 / 0 | yes | cmu/22_05.bvh + cmu/23_05.bvh, 0.2-4 s |
| `ArmRound` | A puts a hand on B's shoulder | 2 | 2.27 |  | B 0.84 m ahead, -0.22 m to A's left, turned 153° | 0.15 / 0 / 0.07 / 0 | yes | cmu/22_07.bvh + cmu/23_07.bvh, 0.05-2.3 s |

## Two: bumping into

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `StumbleInto` | A stumbles into B and is caught | 2 | 1.90 |  | B 0.21 m ahead, -0.49 m to A's left, turned 22° | 0.39 / 0 / 1.26 / 0 | yes | cmu/22_12.bvh + cmu/23_12.bvh, 0-1.9 s |

## Two: stepping between

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `HoldBack` | A steps between with the arms out and holds B behind them | 2 | 3.00 |  | B -0.26 m ahead, -0.87 m to A's left, turned 32° | -1.36 / 0 / 0.05 / 69.21 | yes | cmu/22_10.bvh + cmu/23_10.bvh, 0-3 s |

## Two: quarrelling

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `Quarrel` | a quarrel: hands thrown about, close up | 2 | 8.40 |  | B 1.13 m ahead, -0.07 m to A's left, turned 170° | -0.18 / 0 / 1.09 / -128.15 | yes | cmu/18_10.bvh + cmu/19_10.bvh, 0.6-9 s |
| `Quarrel2` | a second quarrel | 2 | 8.40 |  | B 1.11 m ahead, -0.21 m to A's left, turned 155° | -0.53 / 0 / 1.29 / -171.25 | yes | cmu/18_11.bvh + cmu/19_11.bvh, 0.6-9 s |
| `ThreatStool` | A gets up with a stool overhead; B shrinks down on their seat | 2 | 2.80 |  | B 1.79 m ahead, -0.02 m to A's left, turned 178° | 0.15 / 0 / 0.6 / 0 | yes | cmu/22_20.bvh + cmu/23_20.bvh, 0.3-3.1 s |

## Two: meeting

| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |
|---|---|---|---|---|---|---|---|---|
| `Handshake` | they walk up and shake hands | 2 | 2.30 |  | B 1.77 m ahead, -0.03 m to A's left, turned -171° | -0.14 / 0 / 0.05 / 108.26 | yes | cmu/18_01.bvh + cmu/19_01.bvh, 0.1-2.4 s |
| `HighFive` | a high five in passing | 2 | 1.90 |  | B 2.75 m ahead, -0.70 m to A's left, turned 163° | 0.23 / 0 / 1.68 / 0 | yes | cmu/20_11.bvh + cmu/21_11.bvh, 0-1.92 s |

## A blow and what it brings

207 pairs in `moves.json` (`pairs`): 20 behind, 45 hit, 34 hard, 30 fall, 31 block, 46 dodge, 1 cuff. No free recording of one person hitting another allows use in a game, so these are two recordings each, laid out by measuring: how far apart the two stand so that the fist (or the foot) meets the face, the ribs or the raised arm on its landing picture, and when the other's part begins.

## Whose they are

| where from | terms |
|---|---|
| BallPlay-M, github.com/wyhuai/SkillMimic | Apache-2.0, notice kept |
| CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), Bruce Hahne's BVH conversion | free for research and commercial projects worldwide; credit asked for (NSF EIA-0196217) |
| Open Motion Project, ACCAD, The Ohio State University (accad.osu.edu) | CC BY 3.0, credit due |
| the project's own takes (docs/85: NVIDIA Kimodo from words) | NVIDIA Open Model License: free to use and pass on |

The words that must stand in the game's credits:

- Some movements: Open Motion Project by ACCAD / The Ohio State University, CC BY 3.0 (creativecommons.org/licenses/by/3.0), cut, retargeted.
- Some movements were obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
- Some basketball movements: BallPlay-M, SkillMimic, copyright 2024 Yinhuai Wang, Apache-2.0.

Looked at and left out: LaFAN1, Bandai Namco, InterHuman, ExPI, Hi4D, CHI3D (no commercial use, or no changed copies), HDM05 (share alike), Mixamo's own files (may not be passed on), and every site that wants an account.
