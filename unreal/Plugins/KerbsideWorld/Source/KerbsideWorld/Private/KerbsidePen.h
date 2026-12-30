#pragma once

#include "CoreMinimal.h"
#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/Texture2D.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "KerbsideIcons.h"
#include "Rendering/SlateRenderer.h"

/** What the phone (KerbsidePhone.cpp) and the map in the corner (KerbsideCornerMap.cpp) are drawn with. */
namespace KerbsidePen
{
    inline FLinearColor Hex(uint32 Rgb, float Alpha = 1.f)
    {
        FLinearColor C = FLinearColor::FromSRGBColor(FColor((Rgb >> 16) & 255, (Rgb >> 8) & 255, Rgb & 255));
        C.A = Alpha;
        return C;
    }

    /** Every length in units of its own: the phone is 390 of them across. */
    struct FPen
    {
        UCanvas* Canvas;
        FVector2D At;      // its corner on the screen
        float U;           // pixels a unit
        TFunction<UTexture2D*(const FString&, int32)> Picture;   // (AKerbsidePlay's, each made once)

        FSlateFontInfo Font(float Size, bool bBold) const { return FSlateFontInfo(GEngine->GetMediumFont(), FMath::Max(5.f, Size * U * .75f), bBold ? FName(TEXT("Bold")) : FName(TEXT("Regular"))); }
        float Wide(const FString& Text, float Size, bool bBold = false) const
        {
            return FSlateApplication::IsInitialized() && FSlateApplication::Get().GetRenderer() ? FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Text, Font(Size, bBold)).X / U : Text.Len() * Size * .5f;
        }
        void Say(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const
        {
            FCanvasTextItem Item(At + FVector2D(X, Y) * U, FText::FromString(Text), Font(Size, bBold), Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        void Middle(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const { Say(Text, X - Wide(Text, Size, bBold) * .5f, Y, Size, Colour, bBold); }
        void Right(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const { Say(Text, X - Wide(Text, Size, bBold), Y, Size, Colour, bBold); }
        void Box(float X, float Y, float W, float H, const FLinearColor& Colour) const
        {
            FCanvasTileItem Item(At + FVector2D(X, Y) * U, FVector2D(W, H) * U, Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        /** A picture (KerbsideIcons), or for no name a disc, its corner at X, Y; ``UV`` a part of it. */
        void Draw(const FString& Name, float X, float Y, float S, const FLinearColor& Colour, const FBox2D* UV = nullptr, float Whole = 0.f) const
        {
            UTexture2D* T = Picture ? Picture(Name, FMath::CeilToInt((Whole > 0.f ? Whole : S) * U)) : nullptr;
            if (!T || !T->GetResource()) return;
            FCanvasTileItem Item(At + FVector2D(X, Y) * U, T->GetResource(), FVector2D(S, S) * U, UV ? UV->Min : FVector2D(0.0, 0.0), UV ? UV->Max : FVector2D(1.0, 1.0), Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        void Disc(float X, float Y, float R, const FLinearColor& Colour) const { Draw(FString(), X - R, Y - R, R * 2.f, Colour); }
        /** Round at its corners, all of them or the upper or the lower two. (Its pieces do not lie over each other: it may be seen through.) */
        void Round(float X, float Y, float W, float H, float R, const FLinearColor& Colour, bool bUpper = true, bool bLower = true) const
        {
            R = FMath::Min3(R, W * .5f, H * .5f);
            const float A = bUpper ? R : 0.f, B = bLower ? R : 0.f;
            const auto Corner = [&](float CX, float CY, double I, double J) { const FBox2D UV(FVector2D(I, J) * .5, FVector2D(I + 1.0, J + 1.0) * .5); Draw(FString(), CX, CY, R, Colour, &UV, R * 2.f); };
            if (bUpper) { Corner(X, Y, 0.0, 0.0); Corner(X + W - R, Y, 1.0, 0.0); Box(X + R, Y, W - 2.f * R, R, Colour); }
            Box(X, Y + A, W, H - A - B, Colour);
            if (bLower) { Corner(X, Y + H - R, 0.0, 1.0); Corner(X + W - R, Y + H - R, 1.0, 1.0); Box(X + R, Y + H - R, W - 2.f * R, R, Colour); }
        }
        /** A picture white on its colour; or, for somebody who has none, their letters. */
        void Tile(const FString& Name, float X, float Y, float S, const FLinearColor& Tint) const
        {
            Round(X, Y, S, S, S * .28f, Tint);
            if (KerbsideIcons::Path(Name)) Draw(Name, X + S * .2f, Y + S * .2f, S * .6f, FLinearColor::White);
            else { const FString Letters = Name.Left(2).ToUpper(); Middle(Letters, X + S * .5f, Y + S * .24f, S * .38f, FLinearColor::White, true); }
        }
        void Line(float AX, float AY, float BX, float BY, float Thick, const FLinearColor& Colour) const
        {
            FCanvasLineItem Item(At + FVector2D(AX, AY) * U, At + FVector2D(BX, BY) * U);
            Item.LineThickness = FMath::Max(1.f, Thick * U); Item.SetColor(Colour);
            Canvas->DrawItem(Item);
        }
        FBox2D Area(float X, float Y, float W, float H) const { return FBox2D(At + FVector2D(X, Y) * U, At + FVector2D(X + W, Y + H) * U); }
        TArray<FString> Fit(const FString& Text, float Size, float Most, int32 LinesMost, bool bBold = false) const
        {
            TArray<FString> Words, Lines; Text.ParseIntoArray(Words, TEXT(" "));
            FString Line;
            for (const FString& Word : Words)
            {
                const FString Next = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
                if (!Line.IsEmpty() && Wide(Next, Size, bBold) > Most) { Lines.Add(Line); Line = Word; } else Line = Next;
            }
            if (!Line.IsEmpty()) Lines.Add(Line);
            if (Lines.Num() > LinesMost) { Lines.SetNum(LinesMost); Lines.Last() += TEXT("..."); }
            return Lines;
        }
    };
}
