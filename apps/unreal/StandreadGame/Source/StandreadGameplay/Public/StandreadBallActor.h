#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "StandreadBallActor.generated.h"

/**
 * Pure presentation ball actor (11 cm FIFA radius matching lib/league/laws.ts).
 * Chaos physics simulation is strictly disabled so UE5 never adjudicates ball movement.
 */
UCLASS()
class STANDREADGAMEPLAY_API AStandreadBallActor : public AActor
{
    GENERATED_BODY()

public:
    AStandreadBallActor();
    void ApplyAuthoritativeState(double SimX, double SimY, double SimZ);

private:
    UPROPERTY(VisibleAnywhere)
    TObjectPtr<UStaticMeshComponent> BallMesh;
};

