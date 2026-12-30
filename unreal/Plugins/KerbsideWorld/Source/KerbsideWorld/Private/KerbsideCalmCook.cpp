// Packing the city on a Mac with 16 GB (docs/196-download-build.md). The packer loads sixteen packages before it saves one,
// and a square of the city brings some 1,500 models: 13 GB and rising (24 in December). How many is written in the engine, in a
// private member with no setting; with "-KerbsideCalmCook" it is one at a time here, and what is loaded is saved before the next.
#include "CoreMinimal.h"

#if WITH_EDITOR
#include "UObject/ICookInfo.h"
#include "CookOnTheSide/CookOnTheFlyServer.h"
#include "Misc/CommandLine.h"
#include "Misc/DelayedAutoRegister.h"
#include "Misc/Parse.h"
#include "UObject/UObjectIterator.h"

namespace
{
/** The one lawful way to a private member: an explicit instantiation may name it. */
template <auto Member, int32 Which> struct TReach { friend auto Reached(TIntegralConstant<int32, Which>) { return Member; } };
auto Reached(TIntegralConstant<int32, 0>);
auto Reached(TIntegralConstant<int32, 1>);
auto Reached(TIntegralConstant<int32, 2>);
auto Reached(TIntegralConstant<int32, 3>);
template struct TReach<&UCookOnTheFlyServer::LoadBatchSize, 0>;
template struct TReach<&UCookOnTheFlyServer::DesiredSaveQueueLength, 1>;
template struct TReach<&UCookOnTheFlyServer::DesiredLoadQueueLength, 2>;
template struct TReach<&UCookOnTheFlyServer::MaxPreloadAllocated, 3>;

void Calm(UE::Cook::ICookInfo&)
{
    if (!FParse::Param(FCommandLine::Get(), TEXT("KerbsideCalmCook"))) return;
    for (TObjectIterator<UCookOnTheFlyServer> It; It; ++It)
    {
        UCookOnTheFlyServer& Server = **It;
        Server.*Reached(TIntegralConstant<int32, 0>()) = 1;
        Server.*Reached(TIntegralConstant<int32, 1>()) = 0;
        Server.*Reached(TIntegralConstant<int32, 2>()) = 0;
        Server.*Reached(TIntegralConstant<int32, 3>()) = 2;
        UE_LOG(LogTemp, Display, TEXT("Kerbside packing: one package at a time"));
    }
}

FDelayedAutoRegisterHelper GCalmCook(EDelayedRegisterRunPhase::EndOfEngineInit, [] { if (IsRunningCookCommandlet()) UE::Cook::FDelegates::CookStarted.AddStatic(&Calm); });
}
#endif
