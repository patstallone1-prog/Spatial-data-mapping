#pragma once

#include "CoreMinimal.h"
#include "KerbsideWorn.generated.h"

class ACharacter;
class USkeletalMesh;
class USkeletalMeshComponent;

/**
 * What you have on, a piece a place (docs/173-shopping-in-unreal.md). A person is one mesh, clothes and all;
 * with something tried on they are the same person undressed (tools/people/garment_fit.py), and each
 * piece a mesh of its own on their joints, moved by their pose. In your own clothes, nothing is changed.
 */
USTRUCT()
struct KERBSIDEWORLD_API FKerbsideWorn
{
    GENERATED_BODY()

    /** ``Outfit``: place -> piece, as the sidecar tells it (own_top, plain_shirt, sweater...). */
    void Dress(ACharacter* Me, const TMap<FName, FString>& Outfit);
    /** Back in the one mesh. */
    void Undo();

    /** Whether it is all what they came in. Pure. */
    static bool IsOwn(const TMap<FName, FString>& Outfit);
    /** The person whose body this is ("/Game/KerbsideRuntime/People/male_01/..."), or none. Pure. */
    static FString PersonOf(const FString& MeshPath);
    /** The pieces drawn for ``Outfit``: with a dress on for a top, whoever came in one has no bottom of their own,
     *  and once it is off wears the plain one. ``bHas``: whether that person has such a piece. Pure. */
    static TArray<FString> Pieces(const TMap<FName, FString>& Outfit, TFunctionRef<bool(const FString&)> bHas);

private:
    UPROPERTY() TObjectPtr<USkeletalMesh> Was = nullptr;
    UPROPERTY() TArray<TObjectPtr<USkeletalMeshComponent>> On;
    TWeakObjectPtr<ACharacter> Who;
    TMap<FName, FString> Now;
};
