#include "StandreadSimBridgeSubsystem.h"
#include "WebSocketsModule.h"
#include "Modules/ModuleManager.h"

void UStandreadSimBridgeSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    FModuleManager::LoadModuleChecked<FWebSocketsModule>(TEXT("WebSockets"));
}

void UStandreadSimBridgeSubsystem::Deinitialize()
{
    Disconnect();
    Super::Deinitialize();
}

void UStandreadSimBridgeSubsystem::Connect(const FString& Url)
{
    Disconnect();
    Socket = FWebSocketsModule::Get().CreateWebSocket(Url);
    Socket->OnConnected().AddLambda([this]()
    {
        bConnected = true;
        LastError.Empty();
    });
    Socket->OnConnectionError().AddLambda([this](const FString& Error)
    {
        bConnected = false;
        LastError = Error;
    });
    Socket->OnClosed().AddLambda([this](int32 /*StatusCode*/, const FString& Reason, bool /*bWasClean*/)
    {
        bConnected = false;
        LastError = Reason;
    });
    Socket->OnMessage().AddLambda([this](const FString& Message)
    {
        FStandreadSnapshot Snap;
        FString Err;
        if (SimProtoCodec::DecodeSnapshotJson(Message, Snap, Err))
        {
            Snap.ReceivedTimeSeconds = FPlatformTime::Seconds();
            PreviousSnapshot = bHasSnapshot ? LatestSnapshot : Snap;
            LatestSnapshot = MoveTemp(Snap);
            bHasSnapshot = true;
            ++SnapshotCount;
        }
        else if (!Message.Contains(TEXT("\"pong\"")))
        {
            LastError = Err;
        }
    });
    Socket->Connect();
}

void UStandreadSimBridgeSubsystem::Disconnect()
{
    if (Socket.IsValid())
    {
        if (Socket->IsConnected()) Socket->Close();
        Socket.Reset();
    }
    bConnected = false;
}

void UStandreadSimBridgeSubsystem::SendInputCommand(const FStandreadInputCommand& Cmd)
{
    if (!Socket.IsValid() || !bConnected) return;
    FString Json;
    FString Err;
    if (SimProtoCodec::EncodeInputCommandJson(Cmd, Json, Err))
    {
        Socket->Send(Json);
    }
    else
    {
        LastError = Err;
    }
}

bool UStandreadSimBridgeSubsystem::GetInterpolatedSnapshot(double RenderSimDelaySec, FStandreadSnapshot& OutPrev, FStandreadSnapshot& OutNext, float& OutAlpha) const
{
    if (!bHasSnapshot) return false;
    OutPrev = PreviousSnapshot;
    OutNext = LatestSnapshot;
    const double Span = FMath::Max(1.0 / 120.0, LatestSnapshot.ReceivedTimeSeconds - PreviousSnapshot.ReceivedTimeSeconds);
    const double Age = FPlatformTime::Seconds() - LatestSnapshot.ReceivedTimeSeconds;
    OutAlpha = FMath::Clamp(static_cast<float>((Span - RenderSimDelaySec + Age) / Span), 0.0f, 1.0f);
    return true;
}

