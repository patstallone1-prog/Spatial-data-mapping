// The game's own law of steering (unreal/.../KerbsideCarHandling.cpp) driven without the engine, for every car of the table.
//   drive <what> < rows      rows: id top push power brake grip lock wheel kg back nose high wheelbase   (m, s, kg, as server/live/play.mjs sends them)
// What each prints is said where it is done. "old": the law up to 1.4.0, for what has become of it.
#include "KerbsideCarHandling.h"
#include <cstdio>
#include <functional>
#include <iostream>
#include <string>

using H = FKerbsideCarHandling;
constexpr double Mph = 44.704, Deg = 57.29577951308232;
struct Row { std::string Id; FKerbsideCarDrive D; float Base = 276.f; };

//: A car on a flat street: where it is, which way it faces, and how it goes.
struct Car
{
    FKerbsideCarGoing Is; FKerbsideCarDrive D; float Base = 276.f; double X = 0, Y = 0, Yaw = 0; bool bOld = false;
    void Go(const FKerbsideHands& Do, float Dt)
    {
        if (bOld)
        {
            const float V = std::fabs(Is.Speed), Out = (V <= 300.f ? 2.6f : V >= 1400.f ? 1.8f : 2.6f - .8f * (V - 300.f) / 1100.f) * D.Wheel;
            if (Do.Steer * Is.Wheel < 0.f) Is.Wheel = std::fabs(Is.Wheel) <= 4.f * Dt ? 0.f : Is.Wheel - (Is.Wheel > 0 ? 4.f : -4.f) * Dt;
            else { const float R = std::fabs(Do.Steer) > std::fabs(Is.Wheel) ? Out : 2.6f; Is.Wheel = FMath::Clamp(Do.Steer, Is.Wheel - R * Dt, Is.Wheel + R * Dt); }
            Is.Turn = Is.Speed * Is.Wheel * std::min(std::tan(D.Lock) / Base, D.GripCm / std::max(1.f, Is.Speed * Is.Speed));
            const float Bend = FMath::Clamp(FMath::Square(Is.Turn * Is.Speed / D.GripCm), 0.f, 1.f);
            Is.Speed = std::max(0.f, Is.Speed - (62.f + .0000042f * Is.Speed * Is.Speed + 90.f * Bend) * Dt);
        }
        else H::Step(Is, Do, Base, Dt, D);
        const double C = std::cos(Yaw), S = std::sin(Yaw);
        X += (Is.Speed * C - Is.Slide * S) * Dt; Y += (Is.Speed * S + Is.Slide * C) * Dt; Yaw += Is.Turn * Dt;
    }
    double Slip() const { return std::fabs(Is.Speed) + std::fabs(Is.Slide) < 60.0 ? 0.0 : std::atan2(Is.Slide, std::fabs(Is.Speed)); }   // (its nose out of the way it goes)
    double Loose() const { return std::fabs(Is.Speed) + std::fabs(Is.Slide) < 60.0 ? 0.0 : std::atan2(Is.Slide - Base * D.Nose * Is.Turn, std::fabs(Is.Speed)); }   // (the same at its back wheels: a car that rolls round a bend has none)
    double Course() const { return Yaw + Slip(); }
    double Fast() const { return std::hypot(Is.Speed, Is.Slide); }
};
static Car At(const Row& R, double V, bool bOld = false) { Car C; C.D = R.D; C.Base = R.Base; C.Is.Speed = float(V); C.bOld = bOld; return C; }

int main(int argc, char** argv)
{
    const std::string What = argc > 1 ? argv[1] : "corner"; const bool bOld = argc > 2 && std::string(argv[2]) == "old";
    std::vector<Row> Rows; Row R;
    for (double top, push, power, brake, grip, lock, wheel, kg, back, nose, high, base; std::cin >> R.Id >> top >> push >> power >> brake >> grip >> lock >> wheel >> kg >> back >> nose >> high >> base;)
    {
        R.D.TopCm = top * 100; R.D.PushCm = push * 100; R.D.PowerCm = power * 10000; R.D.BrakeCm = brake * 100; R.D.GripCm = grip * 100; R.D.Lock = lock; R.D.Wheel = wheel; R.D.Kg = kg;
        R.D.Back = back; R.D.Nose = nose; R.D.HighCm = high * 100; R.Base = base * 100; Rows.push_back(R);
    }
    for (const Row& Of : Rows)
    {
        const char* Id = Of.Id.c_str();
        // corner: id mph fps | seconds from the key to a quarter turn of the way it goes; meters on before it; the radius it went round by (m: the way it went for what it turned); mph left; most its nose was out (deg)
        if (What == "corner") for (const int V : { 15, 25, 40, 55 }) for (const int Fps : { 20, 30, 60 })
        {
            Car C = At(Of, V * Mph, bOld); FKerbsideHands Do; Do.Steer = 1.f; double T = 0, Gone = 0, Out = 0;
            for (; T < 12 && C.Course() < 1.5707963; T += 1.0 / Fps) { C.Go(Do, 1.f / Fps); Gone += C.Fast() / Fps; Out = std::max(Out, std::fabs(C.Loose())); }
            std::printf("%s %d %d %.3f %.1f %.1f %.1f %.1f\n", Id, V, Fps, T, C.X / 100, Gone / 157.08, C.Fast() / Mph, Out * Deg);
        }
        // slalom: id meters between cones | the most mph it goes round ten of them 1.2 m to either side without touching one, two keys for a wheel
        if (What == "slalom") for (const double Gap : { 18.0, 30.0 })
        {
            int Best = 0;
            // (Whoever drives looks as far ahead, and swings as wide, as is best for that car.)
            for (const double Look : { .15, .25, .35, .5, .7, .9 }) for (const double W : { 90.0, 130.0, 180.0 }) for (int V = Best + 1; V <= 75; ++V)
            {
                Car C = At(Of, V * Mph, bOld); bool bClean = true; const double G = Gap * 100;
                for (double T = 0; T < 60 && C.X < G * 10.5 && bClean; T += 1.0 / 60)
                {
                    const double On = C.X + C.Fast() * Look, Want = W * std::sin(3.14159265 * On / G), Y = C.Y + std::sin(C.Course()) * C.Fast() * Look;
                    FKerbsideHands Do; Do.Steer = Want - Y > 8 ? 1.f : Want - Y < -8 ? -1.f : 0.f; C.Go(Do, 1.f / 60); C.Is.Speed = float(V * Mph);
                    const int N = int(std::lround(C.X / G - .5)); if (N >= 0 && N < 10 && std::fabs(C.X - (N + .5) * G) < C.Fast() / 60 * .51 && (N % 2 ? -C.Y : C.Y) < 20) bClean = false;
                    if (std::fabs(C.Y) > 350 || std::fabs(C.Loose()) > .6) bClean = false;
                }
                if (bClean) Best = V; else if (V > Best + 6) break;
            }
            std::printf("%s %.0f %d\n", Id, Gap, Best);
        }
        // hand: id fps | the most its nose is out with the hand brake pulled and the wheel over for .8 s at 40 mph; and how far it still is 1.5 s after that: steered against, let go, and held over; turned in all when caught
        if (What == "hand") for (const int Fps : { 20, 30, 60 })
        {
            double Most = 0, After[3], Turned = 0;
            for (int How = 0; How < 3; ++How)
            {
                Car C = At(Of, 40 * Mph);
                for (double T = 0; T < 2.3; T += 1.0 / Fps)
                {
                    FKerbsideHands Do; Do.bHandbrake = T < .8; Do.Steer = T < .8 ? 1.f : How == 2 ? 1.f : How == 1 ? 0.f : C.Loose() < -.05 ? -1.f : C.Loose() > .05 ? 1.f : 0.f; Do.Forward = T < .8 || std::fabs(C.Loose()) > .15 ? 0.f : 1.f;
                    C.Go(Do, 1.f / Fps); Most = std::max(Most, std::fabs(C.Loose()));
                }
                After[How] = std::fabs(C.Loose()); if (!How) Turned = C.Yaw;
            }
            std::printf("%s %d %.1f %.1f %.1f %.1f %.1f\n", Id, Fps, Most * Deg, After[0] * Deg, After[1] * Deg, After[2] * Deg, Turned * Deg);
        }
        // power: id | its nose out of its way at most, full gas and full wheel from 15 mph for 3 s; the same with the gas at nothing; radius at the end of each (m); and braked hard into a bend at 45 mph
        if (What == "power")
        {
            double Out[3] = {}, Rad[3] = {};
            for (int How = 0; How < 3; ++How)
            {
                Car C = At(Of, (How == 2 ? 45 : 18) * Mph); double Was = 0, K = 0; FKerbsideHands Do; Do.Steer = 1.f; Do.Forward = How == 0; 
                for (double T = 0; T < (How == 2 ? 1.6 : 3); T += 1.0 / 60) { Do.Back = How == 2 && T > .5; C.Go(Do, 1.f / 60); K = (C.Course() - Was) * 60; Was = C.Course(); Out[How] = std::max(Out[How], std::fabs(C.Loose())); }
                Rad[How] = C.Fast() / std::max(.01, K) / 100;
            }
            std::printf("%s %.1f %.1f %.1f %.1f %.1f\n", Id, Out[0] * Deg, Out[1] * Deg, Rad[0], Rad[1], Out[2] * Deg);
        }
        // tap: id fps | degrees turned by a tenth of a second of the key at 31 mph, and by how much it still turns a second and a half on; metres off its line in 5 s with no key
        if (What == "tap") for (const int Fps : { 20, 30, 60 })
        {
            Car C = At(Of, 31 * Mph); for (double T = 0; T < 1.6; T += 1.0 / Fps) { FKerbsideHands Do; Do.Steer = T < .099 ? 1.f : 0.f; C.Go(Do, 1.f / Fps); }
            std::printf("%s %d %.2f %.4f\n", Id, Fps, C.Yaw * Deg, std::fabs(C.Is.Turn));
        }
        // stand: id | mph after 4 s and 60 s of gas; meters to a stand from 31 mph on the brake, the hand brake, and held; speed after the brake is held 2.5 s more
        if (What == "stand")
        {
            Car A = At(Of, 0); FKerbsideHands Gas; Gas.Forward = 1.f; double Four = 0; for (double T = 0; T < 60; T += .02) { A.Go(Gas, .02f); if (T < 4) Four = A.Is.Speed; }
            double Gone[3], Backs = 0;
            for (int How = 0; How < 3; ++How) { Car C = At(Of, 31 * Mph); FKerbsideHands Do; Do.Back = How == 0; Do.bHandbrake = How == 1; Do.bHold = How == 2; double T = 0; for (; T < 15 && C.Is.Speed > 0.f; T += .02) C.Go(Do, .02f); Gone[How] = C.X / 100; if (!How) { for (T = 0; T < 2.5; T += .02) C.Go(Do, .02f); Backs = C.Is.Speed / Mph; } }
            std::printf("%s %.1f %.1f %.1f %.1f %.1f %.1f\n", Id, Four / Mph, A.Is.Speed / Mph, Gone[0], Gone[1], Gone[2], Backs);
        }
        // still: id | standing with the wheel over for 2 s: the most it turned (deg), and went (cm); braked to a stand and held .3 s more: the fastest it goes either way then (cm/s); hand brake and wheel at 40 mph: degrees round after .8 s
        if (What == "still")
        {
            Car C = At(Of, 0); FKerbsideHands Do; Do.Steer = 1.f; double Turned = 0, Went = 0, Creeps = 0; for (double T = 0; T < 2; T += .02) { C.Go(Do, .02f); Turned = std::max(Turned, std::fabs(C.Yaw) * Deg); Went = std::max(Went, std::hypot(C.X, C.Y)); }
            Car B = At(Of, 31 * Mph); FKerbsideHands S; S.Back = 1.f; double T = 0; while (T < 15 && B.Is.Speed > 0.f) { B.Go(S, .02f); T += .02; } for (int I = 0; I < 15; ++I) { B.Go(S, .02f); Creeps = std::max(Creeps, double(std::fabs(B.Is.Speed))); }
            Car H1 = At(Of, 40 * Mph); FKerbsideHands H2; H2.Steer = 1.f; H2.bHandbrake = true; for (T = 0; T < .799; T += .02) H1.Go(H2, .02f);
            std::printf("%s %.6f %.6f %.6f %.1f\n", Id, Turned, Went, Creeps, H1.Yaw * Deg);
        }
        // trace: everything, a line every tenth of a second: <mph> <how: hand | power | flick>
        if (What == "trace" && Of.Id == argv[2])
        {
            Car C = At(Of, std::stod(argv[3]) * Mph); const std::string How = argv[4];
            for (int I = 0; I < 240; ++I) { const double T = I / 60.0; FKerbsideHands Do; Do.Steer = How == "flick" ? (T < .5 ? -1.f : T < 2 ? 1.f : 0.f) : T < 2 ? 1.f : 0.f; Do.bHandbrake = How == "hand" && T < .8; Do.Forward = How == "power" ? 1.f : 0.f; if (I % 6 == 0) std::printf("%.1f  mph %.1f  loose %.1f  turn %.0f/s  front %.1f  skid %.2f %.2f  ahead %.0f\n", T, C.Fast() / Mph, C.Loose() * Deg, C.Is.Turn * Deg, C.Is.Front * Deg, C.Is.SkidFront, C.Is.SkidBack, C.Is.Ahead); C.Go(Do, 1.f / 60); }
        }
    }
}
