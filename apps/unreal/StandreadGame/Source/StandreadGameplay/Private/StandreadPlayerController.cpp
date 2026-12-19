#include "StandreadPlayerController.h"
#include "StandreadHUD.h"
#include "StandreadSimBridgeSubsystem.h"
#include "StandreadCoordTransform.h"
#include "Engine/GameInstance.h"
#include "InputCoreTypes.h"

AStandreadPlayerController::AStandreadPlayerController()
{
    bShowMouseCursor = false;
    PrimaryActorTick.bCanEverTick = true;
}

FString AStandreadPlayerController::CameraLabel() const
{
    switch (CameraMode)
    {
    case EStandreadCameraMode::Tactical: return TEXT("Tactical");
    case EStandreadCameraMode::PlayerFollow: return TEXT("PlayerFollow");
    default: return TEXT("Broadcast");
    }
}

void AStandreadPlayerController::CycleCameraMode()
{
    const uint8 Next = (static_cast<uint8>(CameraMode) + 1) % 3;
    CameraMode = static_cast<EStandreadCameraMode>(Next);
    if (AStandreadHUD* StandreadHUD = Cast<AStandreadHUD>(GetHUD()))
    {
        StandreadHUD->ActiveCameraLabel = CameraLabel();
    }
}

void AStandreadPlayerController::PlayerTick(float DeltaTime)
{
    Super::PlayerTick(DeltaTime);

    const bool bCamDown = IsInputKeyDown(EKeys::C);
    if (bCamDown && !bCameraKeyWasDown) CycleCameraMode();
    bCameraKeyWasDown = bCamDown;

    const bool bPauseDown = IsInputKeyDown(EKeys::P);
    if (bPauseDown && !bPauseKeyWasDown) bPauseLatched = true;
    bPauseKeyWasDown = bPauseDown;

    const bool bResetDown = IsInputKeyDown(EKeys::R);
    if (bResetDown && !bResetKeyWasDown) bResetLatched = true;
    bResetKeyWasDown = bResetDown;

    // 60 Hz authoritative input send cadence
    InputAccumulatorSec += DeltaTime;
    constexpr double TickInterval = 1.0 / 60.0;
    if (InputAccumulatorSec >= TickInterval)
    {
        InputAccumulatorSec = FMath::Fmod(InputAccumulatorSec, TickInterval);
        double X = 0.0;
        double Z = 0.0;
        if (IsInputKeyDown(EKeys::D) || IsInputKeyDown(EKeys::Right)) X += 1.0;
        if (IsInputKeyDown(EKeys::A) || IsInputKeyDown(EKeys::Left)) X -= 1.0;
        if (IsInputKeyDown(EKeys::W) || IsInputKeyDown(EKeys::Up)) Z -= 1.0;
        if (IsInputKeyDown(EKeys::S) || IsInputKeyDown(EKeys::Down)) Z += 1.0;

        const double Len = FMath::Sqrt(X * X + Z * Z);
        if (Len > 1.0)
        {
            X /= Len;
            Z /= Len;
        }

        FStandreadInputCommand Cmd;
        Cmd.ClientSeq = ++ClientSeq;
        Cmd.X = X;
        Cmd.Z = Z;
        Cmd.bSprint = IsInputKeyDown(EKeys::LeftShift) || IsInputKeyDown(EKeys::RightShift);
        Cmd.bShoot = IsInputKeyDown(EKeys::E);
        if (IsInputKeyDown(EKeys::SpaceBar)) Cmd.PassTargetId = TEXT("wing");
        Cmd.bPause = bPauseLatched;
        Cmd.bReset = bResetLatched;
        bPauseLatched = false;
        bResetLatched = false;

        if (UGameInstance* GI = GetGameInstance())
        {
            if (UStandreadSimBridgeSubsystem* Bridge = GI->GetSubsystem<UStandreadSimBridgeSubsystem>())
            {
                Bridge->SendInputCommand(Cmd);
            }
        }
    }

    UpdateCameraTransform(DeltaTime);
}

void AStandreadPlayerController::UpdateCameraTransform(float /*DeltaTime*/)
{
    FVector CamLoc(0.0, 4200.0, 1800.0);
    FVector LookAt(0.0, 0.0, 0.0);

    if (const UGameInstance* GI = GetGameInstance())
    {
        if (const UStandreadSimBridgeSubsystem* Bridge = GI->GetSubsystem<UStandreadSimBridgeSubsystem>())
        {
            const FStandreadSnapshot& Snap = Bridge->GetLatestSnapshot();
            const StandreadCoord::FVec3d BallUE = StandreadCoord::SimToUEPosition(Snap.Ball.X, Snap.Ball.Y, Snap.Ball.Z);
            LookAt = FVector(BallUE.X, BallUE.Y, BallUE.Z);

            switch (CameraMode)
            {
            case EStandreadCameraMode::Broadcast:
                CamLoc = FVector(LookAt.X * 0.65, 4200.0, 1800.0);
                break;
            case EStandreadCameraMode::Tactical:
                CamLoc = FVector(0.0, 120.0, 7200.0);
                LookAt = FVector(0.0, 0.0, 0.0);
                break;
            case EStandreadCameraMode::PlayerFollow:
                CamLoc = LookAt + FVector(-950.0, 0.0, 420.0);
                break;
            }
        }
    }

    SetControlRotation((LookAt - CamLoc).Rotation());
    if (APawn* P = GetPawn())
    {
        P->SetActorLocationAndRotation(CamLoc, (LookAt - CamLoc).Rotation());
    }
}
