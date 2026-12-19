#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "StandreadStadiumActor.generated.h"

/**
 * Presentation-only Standread Arena One actor (105m x 68m FIFA Law 1 pitch).
 * Loads imported Blender FBX asset if present; falls back to scaled plane.
 * Physics simulation is strictly disabled so UE5 never overrides SimProto v1.
 */
UCLASS()
class STANDREADGAMEPLAY_API AStandreadStadiumActor : public AActor
{
    GENERATED_BODY()

public:
    AStandreadStadiumActor();

private:
    UPROPERTY(VisibleAnywhere)
    TObjectPtr<UStaticMeshComponent> StadiumMesh;
};
