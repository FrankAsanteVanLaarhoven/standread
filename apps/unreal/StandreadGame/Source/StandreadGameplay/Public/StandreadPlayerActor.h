#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "SimProtoTypes.h"
#include "StandreadPlayerActor.generated.h"

class UAnimSequence;

/**
 * Presentation-only footballer actor driven solely by SimProto v1 snapshots.
 * Uses verified handedness-inverted yaw: UE.Yaw = -RadiansToDegrees(Sim.yaw).
 */
UCLASS()
class STANDREADGAMEPLAY_API AStandreadPlayerActor : public AActor
{
    GENERATED_BODY()

public:
    AStandreadPlayerActor();
    void ApplyAuthoritativeState(const FStandreadPlayerState& State);
    void TriggerKickPresentation();
    FVector GetFootSocketWorldLocation() const;

    UPROPERTY(BlueprintReadOnly) FString ActorId;
    UPROPERTY(BlueprintReadOnly) FString Side;

private:
    UPROPERTY(VisibleAnywhere)
    TObjectPtr<USceneComponent> ActorRoot;

    UPROPERTY(VisibleAnywhere)
    TObjectPtr<USkeletalMeshComponent> SkeletalMesh;

    UPROPERTY(VisibleAnywhere)
    TObjectPtr<UStaticMeshComponent> FallbackBodyMesh;

    UPROPERTY() TObjectPtr<UAnimSequence> AnimIdle;
    UPROPERTY() TObjectPtr<UAnimSequence> AnimJog;
    UPROPERTY() TObjectPtr<UAnimSequence> AnimSprint;
    UPROPERTY() TObjectPtr<UAnimSequence> AnimKick;
    UPROPERTY() TObjectPtr<UAnimSequence> ActiveAnim;

    double StridePhase = 0.0;
};

