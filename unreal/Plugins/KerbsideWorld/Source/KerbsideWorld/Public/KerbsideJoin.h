#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideJoin.generated.h"

class UStaticMesh;
class UStaticMeshComponent;

/**
 * Several models of one place made one model with several materials (tools/unreal/join_rooms.py, docs/194).
 * The same corners, colours, picture places and materials; Unreal then opens, sets up and draws one thing in
 * place of dozens. In the editor only.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideJoinLibrary : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    /** Nanite holds 64 materials a model; some room is left. */
    static constexpr int32 MostMaterials = 60;

    /** How a piece stands, is drawn and is met, in one line: only pieces with the same line are joined.
     *  Empty for one that must stay as it is (see-through, or with copies or levels of its own). */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static FString Settings(UStaticMeshComponent* Piece);

    /** What pieces are together, as JSON: triangles and surface (cm2) of each material worn, the box they fill
     *  in their own frame, and the triangles one meets. The same before and after, or the join is not kept. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static FString Describe(const TArray<UStaticMeshComponent*>& Pieces);

    /** One model of these pieces, in the frame they share, in a new package. Not saved here. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static UStaticMesh* Join(const TArray<UStaticMeshComponent*>& Pieces, const FString& PackageName);
};
