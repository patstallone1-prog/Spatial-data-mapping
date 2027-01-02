#pragma once

#include "CoreMinimal.h"
#include "KerbsideCarCrush.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideCarMarks.generated.h"

class AKerbsideLiveCity;
class FJsonObject;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UStaticMesh;
class UStaticMeshComponent;
struct FStreamableHandle;
class UTexture2D;

/**
 * What crashes and shots have left on the cars, as they are drawn (docs/220-cars.md). The sidecar keeps it and works out how each
 * body is bent (docs/city/car-dents.mjs): Unreal is told a number with each vehicle, and asks for the rest when that is another.
 * All of it is one small picture: a line of 288 x 9 places for each of Rows cars, read by the twins of the cars' own materials
 * (``_Hurt``, tools/unreal/car_damage_setup.py), which bend and mark what wears them. Only a car with something on it wears them: a
 * car as new is drawn as it always was, and nothing is built again in any frame.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideCarMarks : public UWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideCarMarks* In(const UWorld* World);
    virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override { return Type == EWorldType::Game || Type == EWorldType::PIE; }

    static constexpr int32 Wide = 288, High = 9, Rows = 24;
    /** The custom primitive data of a car's part that says which line is its own. */
    static constexpr int32 RowData = 8;

    /** Everything the first damaged car will need, made as the city begins: the twins of all these bodies' materials read, and one part with
     *  each of them stood before the camera, too small to see, for a moment. Their drawing programs (and the smoke's) are made then. Left to the
     *  first crash it stood still up to .8 s at a time (1 January 2027), or, in the packed game, went on without the parts till they were ready. */
    void Ready(TArrayView<const TObjectPtr<UStaticMesh>> Meshes);
    virtual void Deinitialize() override;

    /** ``Parts`` are the car ``Id``'s, with so much on it (the sidecar's number; 0: as new). ``Shown``: what they were last dressed for,
     *  kept by whoever has them. ``IsWheel``: parts that are never bent. Called as often as you like: it does something when there is more. */
    void Show(AKerbsideLiveCity* City, const FString& Id, int32 Dmg, TArrayView<const TObjectPtr<UStaticMeshComponent>> Parts, TFunctionRef<bool(int32)> IsWheel, int32& Shown);
    /** The parts are somebody else's now. */
    static void Undress(TArrayView<const TObjectPtr<UStaticMeshComponent>> Parts, int32& Shown);
    /** A blow, in the tick it is felt: what it does to this car goes in from now on, as long as the two press on each other (KerbsideCarCrush.h).
     *  Returns which blow to it this is, for Take. */
    int32 Blow(const FString& Id, const FKerbsideCarShell& Shell, const FKerbsideLanded& Landed, double ClosingMs);
    /** Every tick: what is going in goes in further. */
    void Grow();
    /** Struck so lately that the sidecar may not have said so yet: it is drawn by what was worked out here. */
    bool IsFresh(const FString& Id) const;
    /** What is on it once all of it is in; null: nothing is known of it. */
    const FKerbsideHarm* HarmOf(const FString& Id) const { const FLine* L = Lines.FindByPredicate([&Id](const FLine& Q) { return Q.Id == Id; }); return L ? &L->Harm : nullptr; }
    /** What the sidecar has on this car: its line, and the same in words (``harm``), which the next blow is added to. ``ForBlow``: the blow it answers;
     *  one that has been struck again since keeps what it has till that is answered too. */
    void Take(const FString& Id, int32 Dmg, const TSharedPtr<FJsonObject>& Told, int32 ForBlow = -1);
    /** ``harm`` read. Pure. */
    static FKerbsideHarm ReadHarm(const TSharedPtr<FJsonObject>& Told);
    /** Smoke from under a bonnet: ``Amount`` 0 (none) to 1. Made when it is first needed. */
    void Smoke(USceneComponent* Root, const FTransform& At, float Amount, TArray<TObjectPtr<USceneComponent>>& Puffs);

    /** The line of a car's marks as the sidecar sends it: base64 of 288 x 9 x 4 halves. Pure. */
    static bool ReadRow(const FString& Text, TArray<FFloat16>& Out);

private:
    struct FLine
    {
        /** ``Has``: the sidecar's number for what is drawn; Own: what was worked out here, and it has not said yet. */
        FString Id; int32 Has = 0, Asked = 0; double AskedAt = -1e9, Used = -1e9;
        FKerbsideHarm Harm; FKerbsideCarShell Shell; FKerbsideLanded Landed;
        double BlowAt = -1e9, Takes = 0.0; int32 Blows = 0; bool bGrows = false, bUnsure = false;
        /** What the sidecar said meanwhile. */
        TArray<FFloat16> NextRow; FKerbsideHarm NextHarm; int32 Next = 0;
    };
    static constexpr int32 Own = -1;
    static constexpr double Trust = 4.0;
    void PutHarm(int32 Row, const FKerbsideHarm& Harm, const FKerbsideCarShell& Shell);
    TArray<float> Work; TArray<FFloat16> WorkHalves;
    FLine* LineOf(const FString& Id, bool bMake, int32& OutRow);
    void Put(int32 Row, const TArray<FFloat16>& Halves);
    bool MakeTable();
    UMaterialInterface* TwinOf(UMaterialInterface* Material);
    static FString TwinPath(const UMaterialInterface* Material);
    /** One part for each twin, before the camera. */
    void StandThemUp();
    struct FFirst { TWeakObjectPtr<UStaticMesh> Mesh; TWeakObjectPtr<UMaterialInterface> Material; int32 Slot = 0; };
    TArray<FFirst> Firsts;
    TSharedPtr<FStreamableHandle> Coming;
    bool bReadied = false;
    TArray<FLine> Lines;
    UPROPERTY(Transient) TObjectPtr<UTexture2D> Table;
    /** By the material a part has: what it wears when it is hurt (null: nothing else). One for every car. */
    UPROPERTY(Transient) TMap<TObjectPtr<UMaterialInterface>, TObjectPtr<UMaterialInterface>> Twins;
    UPROPERTY(Transient) TObjectPtr<UMaterialInterface> SmokeMaterial;
};
