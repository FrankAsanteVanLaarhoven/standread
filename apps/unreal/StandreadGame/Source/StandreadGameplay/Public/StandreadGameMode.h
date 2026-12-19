#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "StandreadGameMode.generated.h"

class AStandreadBallActor;
class AStandreadPlayerActor;
class AStandreadStadiumActor;

UCLASS()
class STANDREADGAMEPLAY_API AStandreadGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    AStandreadGameMode();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;

    int32 GetSpawnedPlayerCount() const { return PlayerActors.Num(); }
    bool HasBallActor() const { return BallActor != nullptr; }
    bool HasStadiumActor() const { return StadiumActor != nullptr; }
    AStandreadBallActor* GetBallActor() const { return BallActor.Get(); }
    AStandreadPlayerActor* GetPlayerActor(const FString& Id) const
    {
        const TObjectPtr<AStandreadPlayerActor>* Found = PlayerActors.Find(Id);
        return Found ? Found->Get() : nullptr;
    }

private:
    UPROPERTY() TObjectPtr<AStandreadStadiumActor> StadiumActor;
    UPROPERTY() TObjectPtr<AStandreadBallActor> BallActor;
    UPROPERTY() TMap<FString, TObjectPtr<AStandreadPlayerActor>> PlayerActors;
};

