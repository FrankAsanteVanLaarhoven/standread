#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "StandreadHUD.generated.h"

/**
 * Broadcast-style telemetry HUD driven by StandreadTokens.h and live SimProto v1 state.
 * Displays rulesVersion, tick, FNV-1a authorityHash, FPS, foot-to-ball contact error, and disconnect alerts.
 */
UCLASS()
class STANDREADUI_API AStandreadHUD : public AHUD
{
    GENERATED_BODY()

public:
    virtual void DrawHUD() override;

    double LastFootToBallErrorCm = 0.0;
    FString ActiveCameraLabel = TEXT("Broadcast");
};

