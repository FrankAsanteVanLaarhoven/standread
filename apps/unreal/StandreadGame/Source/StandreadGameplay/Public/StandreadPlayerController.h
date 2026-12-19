#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "StandreadPlayerController.generated.h"

UENUM(BlueprintType)
enum class EStandreadCameraMode : uint8
{
    Broadcast,
    Tactical,
    PlayerFollow
};

/**
 * Captures keyboard/gamepad controls (WASD, Shift Sprint, Space Pass, E Shoot,
 * P Pause, R Reset, C Camera cycle) and forwards quantized commands at 60 Hz
 * to the authoritative SimHost via UStandreadSimBridgeSubsystem.
 */
UCLASS()
class STANDREADGAMEPLAY_API AStandreadPlayerController : public APlayerController
{
    GENERATED_BODY()

public:
    AStandreadPlayerController();
    virtual void PlayerTick(float DeltaTime) override;

    UFUNCTION(BlueprintCallable, Category = "Standread|Camera")
    void CycleCameraMode();

    EStandreadCameraMode GetCameraMode() const { return CameraMode; }

private:
    EStandreadCameraMode CameraMode = EStandreadCameraMode::Broadcast;
    int32 ClientSeq = 0;
    double InputAccumulatorSec = 0.0;
    bool bPauseLatched = false;
    bool bResetLatched = false;
    bool bCameraKeyWasDown = false;
    bool bPauseKeyWasDown = false;
    bool bResetKeyWasDown = false;

    void UpdateCameraTransform(float DeltaTime);
    FString CameraLabel() const;
};
