#include "KerbsideIcons.h"

#include "Engine/Texture2D.h"

namespace
{
    struct FIconText { const TCHAR* Name; const TCHAR* Path; };
    const FIconText IconTexts[] = {
#include "KerbsideIconList.h"
    };
    constexpr double IconBox = 24.0, IconHalf = 1.0;
}

const TCHAR* KerbsideIcons::Path(const FString& Name)
{
    for (const FIconText& W : IconTexts) if (Name == W.Name) return W.Path;
    return nullptr;
}

TArray<FString> KerbsideIcons::Names()
{
    TArray<FString> Out;
    for (const FIconText& W : IconTexts) Out.Add(W.Name);
    return Out;
}

bool KerbsideIcons::Parse(const FString& Text, FLines& Out)
{
    Out.Reset();
    TArray<FString> Bits; Text.ParseIntoArray(Bits, TEXT(" "));
    int32 I = 0; bool bGood = true;
    const auto Next = [&]() { if (I >= Bits.Num() || !Bits[I].IsNumeric()) { bGood = false; return 0.0; } return FCString::Atod(*Bits[I++]); };
    const auto Point = [&]() { const double X = Next(), Y = Next(); return FVector2D(X, Y); };
    while (bGood && I < Bits.Num())
    {
        const FString Does = Bits[I++];
        if (Does == TEXT("M")) { Out.AddDefaulted(); Out.Last().Add(Point()); continue; }
        if (Does == TEXT("O"))
        {
            const FVector2D C = Point(); const double R = Next();
            Out.AddDefaulted();
            for (int32 K = 0; K <= 32; ++K) { const double A = UE_DOUBLE_TWO_PI * K / 32.0; Out.Last().Add(C + FVector2D(FMath::Cos(A), FMath::Sin(A)) * R); }
            continue;
        }
        if (!Out.Num() || !Out.Last().Num()) return false;
        TArray<FVector2D>& Run = Out.Last();
        const FVector2D From = Run.Last();
        if (Does == TEXT("L")) Run.Add(Point());
        else if (Does == TEXT("Q")) { const FVector2D C = Point(), To = Point(); for (int32 K = 1; K <= 8; ++K) { const double T = K / 8.0, S = 1.0 - T; Run.Add(From * (S * S) + C * (2.0 * S * T) + To * (T * T)); } }
        else if (Does == TEXT("C")) { const FVector2D C = Point(), E = Point(), To = Point(); for (int32 K = 1; K <= 14; ++K) { const double T = K / 14.0, S = 1.0 - T; Run.Add(From * (S * S * S) + C * (3.0 * S * S * T) + E * (3.0 * S * T * T) + To * (T * T * T)); } }
        else if (Does == TEXT("Z")) { const FVector2D First = Run[0]; Run.Add(First); }
        else return false;
    }
    return bGood && Out.Num() > 0;
}

float KerbsideIcons::Cover(const FLines& Lines, const FVector2D& At, double Half, double Pixel)
{
    double Near = TNumericLimits<double>::Max();
    for (const TArray<FVector2D>& Run : Lines) for (int32 I = 1; I < Run.Num(); ++I)
    {
        const FVector2D Along = Run[I] - Run[I - 1], To = At - Run[I - 1];
        const double Long = Along.SizeSquared(), T = Long > UE_DOUBLE_SMALL_NUMBER ? FMath::Clamp(FVector2D::DotProduct(To, Along) / Long, 0.0, 1.0) : 0.0;
        Near = FMath::Min(Near, (To - Along * T).Size());
    }
    return static_cast<float>(FMath::Clamp((Half - Near) / Pixel + .5, 0.0, 1.0));
}

UTexture2D* KerbsideIcons::Make(const FString& Name, int32 Pixels)
{
    const int32 N = FMath::Clamp(Pixels, 2, 512);
    FLines Lines;
    if (!Name.IsEmpty()) { const TCHAR* Text = Path(Name); if (!Text || !Parse(Text, Lines)) return nullptr; }
    TArray64<uint8> Dots; Dots.SetNumUninitialized(static_cast<int64>(N) * N * 4);
    const double Pixel = IconBox / N, R = N * .5;
    for (int32 Y = 0; Y < N; ++Y) for (int32 X = 0; X < N; ++X)
    {
        const float A = Name.IsEmpty() ? static_cast<float>(FMath::Clamp(R - FVector2D(X + .5 - R, Y + .5 - R).Size() + .5, 0.0, 1.0)) : Cover(Lines, FVector2D((X + .5) * Pixel, (Y + .5) * Pixel), IconHalf, Pixel);
        uint8* To = &Dots[(static_cast<int64>(Y) * N + X) * 4];
        To[0] = To[1] = To[2] = 255; To[3] = static_cast<uint8>(FMath::RoundToInt(A * 255.f));
    }
    UTexture2D* Out = UTexture2D::CreateTransient(N, N, PF_B8G8R8A8, NAME_None, Dots);
    if (!Out) return nullptr;
    Out->SRGB = true; Out->Filter = TF_Bilinear; Out->AddressX = TA_Clamp; Out->AddressY = TA_Clamp; Out->NeverStream = true;
    Out->UpdateResource();
    return Out;
}
