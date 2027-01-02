// The game's own law of what a crash does to the bodies. In: a shell, a shell or "-", and three blows (cases.mjs). Out: a car's line of the drawing, each.
// "grow": how the first blow of each goes in, by tenths: the deepest place of the lattice at each.
#include "KerbsideCarCrush.h"
#include <cstdio>
#include <iostream>
#include <sstream>
#include <string>
using C = FKerbsideCarCrush;
static bool Shell(const std::string& Line, FKerbsideCarShell& S)
{
    if (Line == "-") return false;
    std::istringstream I(Line); I >> S.Wide >> S.High >> S.Long >> S.ZFront >> S.ZRear >> S.Tire >> S.Skin >> S.Front[0] >> S.Front[1] >> S.Rear[0] >> S.Rear[1] >> S.Side[0] >> S.Side[1] >> S.Bumper >> S.Edge >> S.Kg; return true;
}
int main(int argc, char**)
{
    std::string Line; const bool bGrow = argc > 1;
    while (std::getline(std::cin, Line))
    {
        FKerbsideCarShell A, B; Shell(Line, A); std::getline(std::cin, Line); const bool bTwo = Shell(Line, B); FKerbsideHarm HA, HB;
        for (int N = 0; N < 3; ++N)
        {
            std::getline(std::cin, Line); std::istringstream I(Line); FKerbsideMeeting M; double YA, YB; int P;
            I >> M.At.X >> M.At.Y >> M.Way.X >> M.Way.Y >> M.Slip.X >> M.Slip.Y >> M.Up >> M.Hard >> M.MyAt.X >> M.MyAt.Y >> YA >> M.TheirAt.X >> M.TheirAt.Y >> YB >> P;
            M.bPost = P; M.MyAhead = { -std::sin(YA), -std::cos(YA) }; M.TheirAhead = { -std::sin(YB), -std::cos(YB) };
            FKerbsideLanded LA, LB; if (!C::Meet(M, A, bTwo ? &B : nullptr, LA, LB)) continue;
            if (bGrow && N == 0) { for (int K = 0; K <= 10; ++K) { TArray<float> Row; C::Row(C::Add(HA, LA, A, K / 10.0), A, Row); double D = 0; for (int J = 0; J < C::NY; ++J) for (int X = 0; X < C::Wide; ++X) { const float* F = &Row[(J * C::Wide + X) * 4]; D = std::max(D, std::sqrt(double(F[0]) * F[0] + F[1] * F[1] + F[2] * F[2])); } std::printf("%.5f ", D); } std::printf("%.5f\n", LA.Depth); }
            HA = C::Add(HA, LA, A); if (bTwo) HB = C::Add(HB, LB, B);
        }
        if (bGrow) continue;
        TArray<float> Row; C::Row(HA, A, Row); for (float F : Row) std::printf("%.5f ", F); std::printf("\n");
        if (bTwo) { C::Row(HB, B, Row); for (float F : Row) std::printf("%.5f ", F); } std::printf("\n");
    }
}
