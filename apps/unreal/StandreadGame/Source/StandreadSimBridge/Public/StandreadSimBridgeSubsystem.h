#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "IWebSocket.h"
#include "SimProtoTypes.h"
#include "StandreadSimBridgeSubsystem.generated.h"

/**
 * Presentation-only WebSocket bridge to the authoritative Standread SimHost.
 * Never advances physics or rules locally; freezes cleanly on disconnect.
 */
UCLASS()
class STANDREADSIMBRIDGE_API UStandreadSimBridgeSubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    void Connect(const FString& Url = TEXT("ws://127.0.0.1:8787/sim"));

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    void Disconnect();

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    bool IsConnected() const { return bConnected; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    void SendInputCommand(const FStandreadInputCommand& Cmd);

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    bool SendSessionMode(const FString& RulesVersion);

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    void SendPing();

    bool GetInterpolatedSnapshot(double RenderSimDelaySec, FStandreadSnapshot& OutPrev, FStandreadSnapshot& OutNext, float& OutAlpha) const;

    const FStandreadSnapshot& GetLatestSnapshot() const { return LatestSnapshot; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    int32 GetSnapshotCount() const { return SnapshotCount; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    int32 GetPongCount() const { return PongCount; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    double GetTransportRttMs() const { return TransportRttMs; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    FString GetLatestAuthorityHash() const { return LatestSnapshot.AuthorityHash; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    FString GetLatestRulesVersion() const { return LatestSnapshot.RulesVersion; }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    int32 GetLatestPlayerCount() const { return LatestSnapshot.Players.Num(); }

    UFUNCTION(BlueprintCallable, Category = "Standread|SimBridge")
    int32 GetLatestTick() const { return LatestSnapshot.Tick; }

    const FString& GetLastError() const { return LastError; }

private:
    TSharedPtr<IWebSocket> Socket;
    FStandreadSnapshot PreviousSnapshot;
    FStandreadSnapshot LatestSnapshot;
    bool bHasSnapshot = false;
    bool bConnected = false;
    int32 SnapshotCount = 0;
    int32 PongCount = 0;
    double TransportRttMs = 0.0;
    FString LastError;
};

