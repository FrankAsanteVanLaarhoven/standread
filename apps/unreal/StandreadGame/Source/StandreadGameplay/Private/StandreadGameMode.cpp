#include "StandreadGameMode.h"
#include "StandreadBallActor.h"
#include "StandreadPlayerActor.h"
#include "StandreadPlayerController.h"
#include "StandreadStadiumActor.h"
#include "StandreadHUD.h"
#include "StandreadSimBridgeSubsystem.h"
#include "StandreadCoordTransform.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"

AStandreadGameMode::AStandreadGameMode()
{
    PrimaryActorTick.bCanEverTick = true;
    HUDClass = AStandreadHUD::StaticClass();
    PlayerControllerClass = AStandreadPlayerController::StaticClass();
}

void AStandreadGameMode::BeginPlay()
{
    Super::BeginPlay();
    if (UWorld* World = GetWorld())
    {
        StadiumActor = World->SpawnActor<AStandreadStadiumActor>(FVector::ZeroVector, FRotator::ZeroRotator);
        BallActor = World->SpawnActor<AStandreadBallActor>(FVector::ZeroVector, FRotator::ZeroRotator);
    }
    if (UGameInstance* GI = GetGameInstance())
    {
        if (UStandreadSimBridgeSubsystem* Bridge = GI->GetSubsystem<UStandreadSimBridgeSubsystem>())
        {
            Bridge->Connect(TEXT("ws://127.0.0.1:8787/sim"));
        }
    }
}

void AStandreadGameMode::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    UGameInstance* GI = GetGameInstance();
    UStandreadSimBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UStandreadSimBridgeSubsystem>() : nullptr;
    if (!Bridge) return;

    FStandreadSnapshot Prev, Next;
    float Alpha = 1.0f;
    if (!Bridge->GetInterpolatedSnapshot(1.0 / 60.0, Prev, Next, Alpha)) return;

    if (BallActor)
    {
        const double BX = FMath::Lerp(Prev.Ball.X, Next.Ball.X, Alpha);
        const double BY = FMath::Lerp(Prev.Ball.Y, Next.Ball.Y, Alpha);
        const double BZ = FMath::Lerp(Prev.Ball.Z, Next.Ball.Z, Alpha);
        BallActor->ApplyAuthoritativeState(BX, BY, BZ);
    }

    UWorld* World = GetWorld();
    if (!World) return;

    TMap<FString, const FStandreadPlayerState*> PrevPlayerMap;
    PrevPlayerMap.Reserve(Prev.Players.Num());
    for (const FStandreadPlayerState& PrevP : Prev.Players)
    {
        PrevPlayerMap.Add(PrevP.Id, &PrevP);
    }

    TSet<FString> ActiveIds;
    ActiveIds.Reserve(Next.Players.Num());
    for (const FStandreadPlayerState& PState : Next.Players)
    {
        ActiveIds.Add(PState.Id);
        TObjectPtr<AStandreadPlayerActor>* Found = PlayerActors.Find(PState.Id);
        AStandreadPlayerActor* Actor = Found ? Found->Get() : nullptr;
        if (!Actor)
        {
            Actor = World->SpawnActor<AStandreadPlayerActor>(FVector::ZeroVector, FRotator::ZeroRotator);
            PlayerActors.Add(PState.Id, Actor);
        }
        if (Actor)
        {
            FStandreadPlayerState Interp = PState;
            if (const FStandreadPlayerState* const* PrevPtr = PrevPlayerMap.Find(PState.Id))
            {
                const FStandreadPlayerState& PP = **PrevPtr;
                Interp.X = FMath::Lerp(PP.X, PState.X, Alpha);
                Interp.Z = FMath::Lerp(PP.Z, PState.Z, Alpha);
                Interp.Vx = FMath::Lerp(PP.Vx, PState.Vx, Alpha);
                Interp.Vz = FMath::Lerp(PP.Vz, PState.Vz, Alpha);
                const double DYaw = FMath::Atan2(FMath::Sin(PState.Yaw - PP.Yaw), FMath::Cos(PState.Yaw - PP.Yaw));
                Interp.Yaw = PP.Yaw + DYaw * Alpha;
            }
            Actor->ApplyAuthoritativeState(Interp);
        }
    }

    // Prune stale player actors when switching modes (e.g. V3 22-player -> V2/V1).
    for (auto It = PlayerActors.CreateIterator(); It; ++It)
    {
        if (!ActiveIds.Contains(It.Key()))
        {
            if (It.Value()) It.Value()->Destroy();
            It.RemoveCurrent();
        }
    }

    // Measure live foot-to-ball contact error on authoritative contact events
    if (BallActor && Next.Events.Num() > 0)
    {
        for (const FStandreadSimEvent& Ev : Next.Events)
        {
            if (Ev.Kind == TEXT("contact"))
            {
                if (TObjectPtr<AStandreadPlayerActor>* Found = PlayerActors.Find(Ev.PlayerId))
                {
                    (*Found)->TriggerKickPresentation();
                    const double DistCm = FVector::Dist((*Found)->GetFootSocketWorldLocation(), BallActor->GetActorLocation());
                    const double ErrorCm = FMath::Abs(DistCm - StandreadCoord::BallRadiusCm);
                    if (APlayerController* PC = World->GetFirstPlayerController())
                    {
                        if (AStandreadHUD* HUD = Cast<AStandreadHUD>(PC->GetHUD()))
                        {
                            HUD->LastFootToBallErrorCm = ErrorCm;
                        }
                    }
                }
            }
        }
    }
}

