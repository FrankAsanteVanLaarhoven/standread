#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "StandreadGameMode.generated.h"

class AStandreadBallActor;
class AStandreadPlayerActor;

UCLASS()
class STANDREADGAMEPLAY_API AStandreadGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    AStandreadGameMode();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;

private:
    UPROPERTY() TObjectPtr<AStandreadBallActor> BallActor;
    UPROPERTY() TMap<FString, TObjectPtr<AStandreadPlayerActor>> PlayerActors;
};

