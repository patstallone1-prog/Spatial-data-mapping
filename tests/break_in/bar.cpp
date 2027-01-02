// The game's own law for the break-in bar: "<grace> <stripes n> <a b>... <holds m> <a b>..." a line in, "<a b>..." a line out.
#include "KerbsideBreakInBar.h"
#include <cstdio>
#include <iostream>
int main()
{
    double G, A, B; int N;
    while (std::cin >> G >> N)
    {
        TArray<FVector2D> S, H; for (int i = 0; i < N; ++i) { std::cin >> A >> B; S.Add({ A, B }); }
        std::cin >> N; for (int i = 0; i < N; ++i) { std::cin >> A >> B; H.Add({ A, B }); }
        for (const FVector2D& P : FKerbsideBreakInBar::Corrected(S, H, G)) std::printf("%.9f %.9f ", P.X, P.Y);
        std::printf("\n");
    }
}
