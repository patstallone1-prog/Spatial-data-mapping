// (Its shares of the white and the black first.)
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
        const TArray<FVector2D> Is = FKerbsideBreakInBar::Corrected(S, H, G); const FVector2D Of = FKerbsideBreakInBar::Shares(S, Is, 1.0);
        std::printf("%.9f %.9f ", Of.X, Of.Y); for (const FVector2D& P : Is) std::printf("%.9f %.9f ", P.X, P.Y);
        std::printf("\n");
    }
}
