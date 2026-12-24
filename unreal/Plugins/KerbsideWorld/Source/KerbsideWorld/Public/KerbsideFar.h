#pragma once

#include "CoreMinimal.h"
#include "WorldPartition/HLOD/HLODBuilder.h"
#include "KerbsideFar.generated.h"

class UMaterialInterface;

/**
 * The far city's stand-in for a square of buildings (docs/157-even-frames.md): every wall, roof, shop
 * front and pane of the square in one mesh, trimmed to what a pixel can show where it is first seen,
 * coloured by each surface's own mean colour, with no picture and nothing to collide with. A pane is
 * dark by day, and some are lit by night (M_KerbsideFar, tools/unreal/streaming_setup.py).
 *
 * Unreal's own maker of such shells (Mesh Approximate) is built for Windows only: on a Mac it is not
 * there, and asking for it stops the build.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideFarBuilder : public UHLODBuilder
{
    GENERATED_BODY()
public:
    UKerbsideFarBuilder(const FObjectInitializer& Initializer);
    /** What is left out of the shell: detail finer than this (cm). A pixel at 200 m is some 25. */
    static constexpr float FinestCm = 20.f;
    /** The far buildings' one material. */
    static const TCHAR* MaterialPath;
    /** A pane's colour by day; its corners are marked with no alpha, for the night. */
    static const FLinearColor Pane;
    /** Parts too fine to be seen from there, by the name the exporter gave them. Pure. */
    static bool TooFine(const FString& Surface);
    /** The trim (of the mesh's own size) that leaves out detail finer than FinestCm. Pure. */
    static float TrimFor(const FBox& Bounds, double SurfaceCm2);
#if WITH_EDITOR
    using UHLODBuilder::Build;
    virtual bool RequiresWarmup() const override { return true; }
    virtual TArray<UActorComponent*> Build(const FHLODBuildContext& Context, const TArray<UActorComponent*>& Sources) const override;
protected:
    /** Every surface keeps its own material (the ground: its colour is the ground's virtual texture). */
    virtual bool KeepsMaterials() const { return false; }
#endif
};

/** The same for a square of ground: merged and trimmed, in the materials it wears near by. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideFarGroundBuilder : public UKerbsideFarBuilder
{
    GENERATED_BODY()
public:
    UKerbsideFarGroundBuilder(const FObjectInitializer& Initializer) : Super(Initializer) {}
#if WITH_EDITOR
protected:
    virtual bool KeepsMaterials() const override { return true; }
#endif
};
