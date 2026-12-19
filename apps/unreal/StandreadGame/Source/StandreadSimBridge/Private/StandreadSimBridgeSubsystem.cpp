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
    TWeakObjectPtr<UStandreadSimBridgeSubsystem> WeakThis(this);
    Socket->OnConnected().AddLambda([WeakThis]()
    {
        if (!WeakThis.IsValid()) return;
        WeakThis->bConnected = true;
        WeakThis->LastError.Empty();
    });
    Socket->OnConnectionError().AddLambda([WeakThis](const FString& Error)
    {
        if (!WeakThis.IsValid()) return;
        WeakThis->bConnected = false;
        WeakThis->LastError = Error;
    });
    Socket->OnClosed().AddLambda([WeakThis](int32 /*StatusCode*/, const FString& Reason, bool /*bWasClean*/)
    {
        if (!WeakThis.IsValid()) return;
        WeakThis->bConnected = false;
        WeakThis->LastError = Reason;
    });
    Socket->OnMessage().AddLambda([WeakThis](const FString& Message)
    {
        if (!WeakThis.IsValid()) return;
        FStandreadSnapshot Snap;
        FString Err;
        double EchoMs = 0.0;
        int32 PongTick = 0;
        if (SimProtoCodec::DecodePongJson(Message, EchoMs, PongTick))
        {
            WeakThis->TransportRttMs = FMath::Max(0.0, FPlatformTime::Seconds() * 1000.0 - EchoMs);
            ++WeakThis->PongCount;
        }
        else if (Message.Contains(TEXT("\"replay_complete\"")))
        {
            // Expected control acknowledgment; preserve LastError.
        }
        else if (Message.Contains(TEXT("\"type\":\"error\"")) || Message.Contains(TEXT("\"type\": \"error\"")))
        {
            WeakThis->LastError = Message.Left(256);
        }
        else if (SimProtoCodec::DecodeSnapshotJson(Message, Snap, Err))
        {
            Snap.ReceivedTimeSeconds = FPlatformTime::Seconds();
            // Never interpolate across rules-version switches or backward tick resets.
            const bool bResetHistory = !WeakThis->bHasSnapshot
                || Snap.RulesVersion != WeakThis->LatestSnapshot.RulesVersion
                || Snap.Tick < WeakThis->LatestSnapshot.Tick;
            WeakThis->PreviousSnapshot = bResetHistory ? Snap : WeakThis->LatestSnapshot;
            WeakThis->LatestSnapshot = MoveTemp(Snap);
            WeakThis->bHasSnapshot = true;
            ++WeakThis->SnapshotCount;
        }
        else
        {
            WeakThis->LastError = Err;
        }
    });
    Socket->Connect();
}

void UStandreadSimBridgeSubsystem::Disconnect()
{
    if (Socket.IsValid())
    {
        Socket->OnConnected().Clear();
        Socket->OnConnectionError().Clear();
        Socket->OnClosed().Clear();
        Socket->OnMessage().Clear();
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

bool UStandreadSimBridgeSubsystem::SendSessionMode(const FString& RulesVersion)
{
    FString Json;
    FString Err;
    if (!SimProtoCodec::EncodeSessionModeJson(RulesVersion, Json, Err))
    {
        LastError = Err;
        return false;
    }
    if (!Socket.IsValid() || !bConnected)
    {
        LastError = TEXT("Socket not connected");
        return false;
    }
    Socket->Send(Json);
    return true;
}

void UStandreadSimBridgeSubsystem::SendPing()
{
    if (!Socket.IsValid() || !bConnected) return;
    FString Json;
    if (SimProtoCodec::EncodePingJson(FPlatformTime::Seconds() * 1000.0, Json))
    {
        Socket->Send(Json);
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

