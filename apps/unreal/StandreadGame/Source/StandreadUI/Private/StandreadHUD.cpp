#include "StandreadHUD.h"
#include "StandreadTokens.h"
#include "StandreadSimBridgeSubsystem.h"
#include "Engine/Canvas.h"
#include "Engine/GameInstance.h"

void AStandreadHUD::DrawHUD()
{
    Super::DrawHUD();
    if (!Canvas) return;

    const UGameInstance* GI = GetGameInstance();
    const UStandreadSimBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UStandreadSimBridgeSubsystem>() : nullptr;

    DrawRect(StandreadTokens::Colors::BgSurface, 18.0f, 18.0f, 440.0f, 118.0f);
    DrawText(TEXT("STANDREAD NEXT — UE 5.8.3 (SIMPROTO v1)"), StandreadTokens::Colors::AccentPitch, 30.0f, 26.0f);

    if (Bridge && Bridge->IsConnected())
    {
        const FStandreadSnapshot& Snap = Bridge->GetLatestSnapshot();
        const FString Line1 = FString::Printf(TEXT("Rules: %s | Tick: %d | Hash: %s"),
            *Snap.RulesVersion, Snap.Tick, *Snap.AuthorityHash);
        const float DeltaSec = GetWorld() ? FMath::Max(GetWorld()->GetDeltaSeconds(), 0.0001f) : 0.0167f;
        const FString Line2 = FString::Printf(TEXT("FPS: %.1f | Actors: %d | Contact Err: %.2f cm | Cam: %s"),
            1.0f / DeltaSec, Snap.Players.Num(), LastFootToBallErrorCm, *ActiveCameraLabel);
        DrawText(Line1, StandreadTokens::Colors::TextPrimary, 30.0f, 52.0f);
        DrawText(Line2, StandreadTokens::Colors::TextSecondary, 30.0f, 76.0f);
        DrawText(TEXT("AUTHORITY: REMOTE SIMHOST (UE PHYSICS DISABLED)"), StandreadTokens::Colors::AccentBroadcast, 30.0f, 100.0f);
    }
    else
    {
        DrawText(TEXT("DISCONNECTED — VISUALS FROZEN (NO LOCAL FALLBACK)"), StandreadTokens::Colors::AccentDanger, 30.0f, 60.0f);
        if (Bridge && !Bridge->GetLastError().IsEmpty())
        {
            DrawText(Bridge->GetLastError(), StandreadTokens::Colors::AccentWarning, 30.0f, 88.0f);
        }
    }
}

