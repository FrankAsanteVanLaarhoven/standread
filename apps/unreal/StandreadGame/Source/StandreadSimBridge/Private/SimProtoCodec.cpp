#include "SimProtoTypes.h"
#include "StandreadCoordTransform.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include <cmath>

namespace SimProtoCodec
{
    bool IsSupportedRulesVersion(const FString& RulesVersion)
    {
        return RulesVersion == TEXT("standread-football-m1.1-v1")
            || RulesVersion == TEXT("standread-football-m1.3-v2")
            || RulesVersion == TEXT("standread-football-m2.1-v3");
    }

    bool DecodeSnapshotJson(const FString& JsonText, FStandreadSnapshot& OutSnapshot, FString& OutError)
    {
        TSharedPtr<FJsonObject> Root;
        const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonText);
        if (!FJsonSerializer::Deserialize(Reader, Root) || !Root.IsValid())
        {
            OutError = TEXT("Invalid JSON");
            return false;
        }
        FString Proto, Type;
        if (!Root->TryGetStringField(TEXT("proto"), Proto) || Proto != TEXT("standread.simproto/1"))
        {
            OutError = TEXT("Unsupported proto version");
            return false;
        }
        if (!Root->TryGetStringField(TEXT("type"), Type) || Type != TEXT("state_snapshot"))
        {
            OutError = TEXT("Not a state_snapshot frame");
            return false;
        }
        if (!Root->TryGetStringField(TEXT("rulesVersion"), OutSnapshot.RulesVersion) || !IsSupportedRulesVersion(OutSnapshot.RulesVersion))
        {
            OutError = TEXT("Unsupported rulesVersion");
            return false;
        }
        if (!Root->TryGetStringField(TEXT("authorityHash"), OutSnapshot.AuthorityHash))
        {
            OutError = TEXT("Missing authorityHash");
            return false;
        }
        const FTCHARToUTF8 HashUtf8(*OutSnapshot.AuthorityHash);
        if (!StandreadCoord::IsFnv1aHashHex(HashUtf8.Get(), static_cast<size_t>(HashUtf8.Length())))
        {
            OutError = TEXT("Invalid FNV-1a authorityHash format");
            return false;
        }

        Root->TryGetStringField(TEXT("sessionId"), OutSnapshot.SessionId);
        Root->TryGetNumberField(TEXT("tick"), OutSnapshot.Tick);
        Root->TryGetBoolField(TEXT("paused"), OutSnapshot.bPaused);

        const TSharedPtr<FJsonObject>* HolderObj = nullptr;
        if (Root->TryGetObjectField(TEXT("holder"), HolderObj) && HolderObj && HolderObj->IsValid())
        {
            (*HolderObj)->TryGetStringField(TEXT("id"), OutSnapshot.HolderId);
        }

        const TSharedPtr<FJsonObject>* BallObj = nullptr;
        if (!Root->TryGetObjectField(TEXT("ball"), BallObj) || !BallObj || !BallObj->IsValid())
        {
            OutError = TEXT("Missing ball object");
            return false;
        }
        if (!(*BallObj)->TryGetNumberField(TEXT("x"), OutSnapshot.Ball.X)
            || !(*BallObj)->TryGetNumberField(TEXT("y"), OutSnapshot.Ball.Y)
            || !(*BallObj)->TryGetNumberField(TEXT("z"), OutSnapshot.Ball.Z)
            || !std::isfinite(OutSnapshot.Ball.X)
            || !std::isfinite(OutSnapshot.Ball.Y)
            || !std::isfinite(OutSnapshot.Ball.Z))
        {
            OutError = TEXT("Ball coordinates missing or non-finite");
            return false;
        }

        const TArray<TSharedPtr<FJsonValue>>* PlayersArr = nullptr;
        if (!Root->TryGetArrayField(TEXT("players"), PlayersArr) || !PlayersArr || PlayersArr->Num() < 1 || PlayersArr->Num() > 22)
        {
            OutError = TEXT("Players array must contain 1..22 actors");
            return false;
        }
        OutSnapshot.Players.Reset();
        for (const TSharedPtr<FJsonValue>& Val : *PlayersArr)
        {
            const TSharedPtr<FJsonObject> PObj = Val->AsObject();
            if (!PObj.IsValid())
            {
                OutError = TEXT("Invalid player entry");
                return false;
            }
            FStandreadPlayerState P;
            if (!PObj->TryGetStringField(TEXT("id"), P.Id) || P.Id.IsEmpty())
            {
                OutError = TEXT("Player id missing or empty");
                return false;
            }
            PObj->TryGetStringField(TEXT("side"), P.Side);
            PObj->TryGetStringField(TEXT("role"), P.Role);
            if (!PObj->TryGetNumberField(TEXT("x"), P.X)
                || !PObj->TryGetNumberField(TEXT("z"), P.Z)
                || !PObj->TryGetNumberField(TEXT("vx"), P.Vx)
                || !PObj->TryGetNumberField(TEXT("vz"), P.Vz)
                || !PObj->TryGetNumberField(TEXT("yaw"), P.Yaw)
                || !std::isfinite(P.X)
                || !std::isfinite(P.Z)
                || !std::isfinite(P.Vx)
                || !std::isfinite(P.Vz)
                || !std::isfinite(P.Yaw))
            {
                OutError = TEXT("Player state numeric field missing or non-finite");
                return false;
            }
            OutSnapshot.Players.Add(MoveTemp(P));
        }

        const TArray<TSharedPtr<FJsonValue>>* EventsArr = nullptr;
        OutSnapshot.Events.Reset();
        if (Root->TryGetArrayField(TEXT("events"), EventsArr) && EventsArr)
        {
            for (const TSharedPtr<FJsonValue>& Val : *EventsArr)
            {
                const TSharedPtr<FJsonObject> EObj = Val->AsObject();
                if (!EObj.IsValid()) continue;
                FStandreadSimEvent E;
                EObj->TryGetNumberField(TEXT("tick"), E.Tick);
                EObj->TryGetStringField(TEXT("kind"), E.Kind);
                EObj->TryGetStringField(TEXT("playerId"), E.PlayerId);
                EObj->TryGetStringField(TEXT("targetId"), E.TargetId);
                OutSnapshot.Events.Add(MoveTemp(E));
            }
        }
        return true;
    }

    bool EncodeInputCommandJson(const FStandreadInputCommand& Cmd, FString& OutJson, FString& OutError)
    {
        if (!StandreadCoord::IsInputVectorValid(Cmd.X, Cmd.Z))
        {
            OutError = TEXT("Input vector non-finite or exceeds unit idempotency band");
            return false;
        }
        TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
        Root->SetStringField(TEXT("type"), TEXT("input_command"));
        Root->SetStringField(TEXT("proto"), TEXT("standread.simproto/1"));
        Root->SetNumberField(TEXT("clientSeq"), Cmd.ClientSeq);

        TSharedRef<FJsonObject> Input = MakeShared<FJsonObject>();
        Input->SetNumberField(TEXT("x"), Cmd.X);
        Input->SetNumberField(TEXT("z"), Cmd.Z);
        Input->SetBoolField(TEXT("sprint"), Cmd.bSprint);
        Input->SetBoolField(TEXT("shoot"), Cmd.bShoot);
        if (Cmd.PassTargetId.IsEmpty()) Input->SetField(TEXT("passTargetId"), MakeShared<FJsonValueNull>());
        else Input->SetStringField(TEXT("passTargetId"), Cmd.PassTargetId);
        if (Cmd.SelectId.IsEmpty()) Input->SetField(TEXT("selectId"), MakeShared<FJsonValueNull>());
        else Input->SetStringField(TEXT("selectId"), Cmd.SelectId);
        Input->SetBoolField(TEXT("pause"), Cmd.bPause);
        Input->SetBoolField(TEXT("reset"), Cmd.bReset);

        Root->SetObjectField(TEXT("input"), Input);
        if (Cmd.bStepNow)
        {
            Root->SetBoolField(TEXT("stepNow"), true);
        }

        const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
        return FJsonSerializer::Serialize(Root, Writer);
    }

    bool EncodeSessionModeJson(const FString& RulesVersion, FString& OutJson, FString& OutError)
    {
        if (!IsSupportedRulesVersion(RulesVersion))
        {
            OutError = TEXT("Unsupported rulesVersion");
            return false;
        }
        TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
        Root->SetStringField(TEXT("type"), TEXT("session_mode"));
        Root->SetStringField(TEXT("proto"), TEXT("standread.simproto/1"));
        Root->SetStringField(TEXT("rulesVersion"), RulesVersion);
        const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
        return FJsonSerializer::Serialize(Root, Writer);
    }

    bool EncodePingJson(double ClientTimeMs, FString& OutJson)
    {
        TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
        Root->SetStringField(TEXT("type"), TEXT("ping"));
        Root->SetStringField(TEXT("proto"), TEXT("standread.simproto/1"));
        Root->SetNumberField(TEXT("t"), ClientTimeMs);
        const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
        return FJsonSerializer::Serialize(Root, Writer);
    }

    bool DecodePongJson(const FString& JsonText, double& OutClientTimeMs, int32& OutTick)
    {
        TSharedPtr<FJsonObject> Root;
        const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonText);
        if (!FJsonSerializer::Deserialize(Reader, Root) || !Root.IsValid()) return false;
        FString Proto, Type;
        if (!Root->TryGetStringField(TEXT("proto"), Proto) || Proto != TEXT("standread.simproto/1")) return false;
        if (!Root->TryGetStringField(TEXT("type"), Type) || Type != TEXT("pong")) return false;
        double TickNum = 0.0;
        if (!Root->TryGetNumberField(TEXT("t"), OutClientTimeMs)) return false;
        Root->TryGetNumberField(TEXT("tick"), TickNum);
        OutTick = static_cast<int32>(TickNum);
        return true;
    }
}

