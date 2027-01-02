#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "Engine/StreamableManager.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideHomes.generated.h"

class UInstancedStaticMeshComponent;
class UPrimitiveComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** One home's rooms (docs/230-homes.md): its own walls and floors, and where the furniture it shares with other homes stands. */
UCLASS(BlueprintType)
class KERBSIDEWORLD_API UKerbsideHomeRooms : public UDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FString Home;
    /** Its origin: everything below is from there, cm. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FVector At = FVector::ZeroVector;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<FVector2D> Foot;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") float High = 0.f;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TSoftObjectPtr<UStaticMesh> Shell;
    /** What one walks on and into. Never drawn. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TSoftObjectPtr<UStaticMesh> Hold;
    /** How the importer turned the models, degrees. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") float ImportYaw = 0.f;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<TSoftObjectPtr<UStaticMesh>> Models;
    /** From how far each model is drawn, cm. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> Drawn;
    /** Six numbers a piece: which model, where it stands, its turn, and 1 where it stands mirrored. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> Pieces;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<FVector> Lamps;
    /** Two numbers a lamp: how far it reaches (cm), and how late it burns (KerbsideHomeLamps.h). */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<FVector2f> LampLight;
    /** The turns of the boxes below, how many of them each has, and the boxes (UKerbsideSolidsComponent). */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> BoxYaws;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<int32> BoxCounts;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> Boxes;

    /** The home as its light sees it: eight numbers a box (where its middle is, its three sizes, its turn, 1 for a floor). Never drawn. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> Shades;

    /** Filled from home_rooms.mjs's file; ``Folder`` holds the models. False where the file is not one. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Homes") bool ReadFile(const FString& Json, const FString& Folder, float InImportYaw);

    /** No distance field for a model of these: the rooms take no part in that lighting, and a home's walls took minutes to reckon. In the editor. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Homes") static bool WithoutDistanceField(UStaticMesh* Mesh);

    static constexpr int32 PieceNumbers = 6, ShadeNumbers = 8;
    /** Where a piece goes, from the home's origin. */
    static FTransform Stands(const FVector& Where, float Yaw, bool bMirrored, float ImportYaw);
};

USTRUCT()
struct FKerbsideHomeAt
{
    GENERATED_BODY()
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FString Home;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FBox Box = FBox(ForceInit);
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TSoftObjectPtr<UKerbsideHomeRooms> Rooms;
};

/** All the homes there are: small, held for as long as the city is. */
UCLASS(BlueprintType)
class KERBSIDEWORLD_API UKerbsideHomeList : public UDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<FKerbsideHomeAt> Homes;
    /** A home put in, or what was known of it replaced. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Homes") void Put(UKerbsideHomeRooms* Rooms);
};

/**
 * Puts the homes' rooms up round whoever looks, and takes them down again. A home is read in the background at NearCm and put up a
 * little each frame (BudgetMs); rooms are drawn to 130 m, so all of it stands before any of it can be seen. A model is one
 * instanced component for all the homes that have it.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideHomes : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static constexpr double NearCm = 16500.0, FarCm = 19500.0, DrawnCm = 13000.0, BudgetMs = 0.8;
    static UKerbsideHomes* In(const UWorld* World);
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** What is up: homes standing, homes on the way, pieces, components. */
    FString Told() const;
    /** Which of these homes should be up, the nearest first: those within NearCm, and those already up within FarCm. */
    static TArray<int32> Wanted(const TArray<FBox>& Boxes, const TArray<bool>& Up, const FVector& Eye);

    /** The home whose furniture the home editor draws itself, piece by piece (KerbsideHomeEditor.cpp), or none: here only its walls stay. */
    void SetBare(const FString& Home);
    /** That home's number in the city, by what HomeAt says; empty for none. */
    FString NameOf(int32 Which) const;
    /** Whether a home stands here with rooms of its own, and how the importer turned its models. */
    bool Has(const FString& Home, float* OutImportYaw = nullptr) const;
    /** The homes' own walls among the components of the world: 1 what one sees, 2 what holds one up, 0 neither. */
    static int32 WallsOf(const UPrimitiveComponent* C);
    /** The lamps of the homes that stand within ``Cm`` of a point (KerbsideHomeLamps.cpp). */
    void LampsRound(const FVector& Eye, double Cm, TArray<struct FKerbsideHomeLamp>& Out) const;
    /** The home, of those that stand, whose rooms a point is in: its number, or -1. */
    int32 HomeAt(const FVector& Point) const;
    /** The standing home nearest to a point, and how far its outline's box is, cm; -1 for none. */
    int32 Nearest(const FVector& Point, double& OutCm) const;
    /** The boxes by which that home's light knows its walls, in the world; false when it does not stand. */
    bool ShadesOf(int32 Which, TArray<FTransform>& Walls, TArray<FTransform>& Floors) const;

private:
    struct FShared { TObjectPtr<UInstancedStaticMeshComponent> Component; int32 Used = 0; };
    struct FUp
    {
        TObjectPtr<UKerbsideHomeRooms> Rooms;
        TSharedPtr<FStreamableHandle> Loading;
        TArray<TObjectPtr<UPrimitiveComponent>> Own;
        TMap<int32, TArray<FTransform>> Waiting;
        TMap<FSoftObjectPath, TArray<FPrimitiveInstanceId>> Standing;
        int32 Step = 0;
        bool bReady = false;
        double Asked = 0.0;
    };
    AActor* Holder();
    void Bring(int32 Which);
    bool Put(FUp& Home);
    void Take(int32 Which);
    /** Its furniture is to be put up (again), or taken away with the walls left standing. */
    static void Fill(FUp& Home);
    void Strip(FUp& Home);
    /** The map's own rooms where a new home stands: not drawn, not met. */
    void Clear();

    UPROPERTY() TObjectPtr<UKerbsideHomeList> List;
    TSharedPtr<FStreamableHandle> Coming;
    TMap<int32, FUp> Up;
    TMap<FSoftObjectPath, FShared> Shared;
    TWeakObjectPtr<AActor> Keeper;
    FString Bare;
    /** With what each of them was met before. */
    TMap<TWeakObjectPtr<UPrimitiveComponent>, TEnumAsByte<ECollisionEnabled::Type>> Cleared;
    float Until = 0.f, ClearIn = 0.f;
    double Worst = 0.0;

public:
    static void AddReferencedObjects(UObject* InThis, FReferenceCollector& Collector);
};
