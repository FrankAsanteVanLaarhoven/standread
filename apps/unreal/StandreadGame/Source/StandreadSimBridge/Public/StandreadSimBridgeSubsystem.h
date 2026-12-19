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

    bool GetInterpolatedSnapshot(double RenderSimDelaySec, FStandreadSnapshot& OutPrev, FStandreadSnapshot& OutNext, float& OutAlpha) const;

    const FStandreadSnapshot& GetLatestSnapshot() const { return LatestSnapshot; }
    int32 GetSnapshotCount() const { return SnapshotCount; }
    double GetTransportRttMs() const { return TransportRttMs; }
    const FString& GetLastError() const { return LastError; }

private:
    TSharedPtr<IWebSocket> Socket;
    FStandreadSnapshot PreviousSnapshot;
    FStandreadSnapshot LatestSnapshot;
    bool bHasSnapshot = false;
    bool bConnected = false;
    int32 SnapshotCount = 0;
    double TransportRttMs = 0.0;
    FString LastError;
};

