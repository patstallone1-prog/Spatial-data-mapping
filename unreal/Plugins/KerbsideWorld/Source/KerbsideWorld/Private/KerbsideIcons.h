#pragma once

#include "CoreMinimal.h"

class UTexture2D;

/** The phone's pictures: lines written in KerbsideIconList.h, made into a white picture at the very size it is drawn, its edges smooth. */
namespace KerbsideIcons
{
    using FLines = TArray<TArray<FVector2D>>;
    /** The lines of a picture (its box is 24 by 24); false when it is not written as KerbsideIconList.h says. Pure. */
    bool Parse(const FString& Path, FLines& Out);
    /** How much of a pixel at ``At`` is covered by lines ``Half`` thick to each side, ``Pixel`` being its size: 0 to 1. Pure. */
    float Cover(const FLines& Lines, const FVector2D& At, double Half, double Pixel);
    /** How a picture is written, or null when there is none of that name. */
    const TCHAR* Path(const FString& Name);
    /** The names of them all. */
    TArray<FString> Names();
    /** A picture by name, or for no name a disc that fills its square; ``Pixels`` a side. */
    UTexture2D* Make(const FString& Name, int32 Pixels);
}
