#pragma once

#include "CoreMinimal.h"
#include "SimProtoTypes.generated.h"

USTRUCT(BlueprintType)
struct FStandreadPlayerState
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) FString Id;
    UPROPERTY(BlueprintReadOnly) FString Side;
    UPROPERTY(BlueprintReadOnly) FString Role;
    UPROPERTY(BlueprintReadOnly) double X = 0.0;
    UPROPERTY(BlueprintReadOnly) double Z = 0.0;
    UPROPERTY(BlueprintReadOnly) double Vx = 0.0;
    UPROPERTY(BlueprintReadOnly) double Vz = 0.0;
    UPROPERTY(BlueprintReadOnly) double Yaw = 0.0;
};

USTRUCT(BlueprintType)
struct FStandreadBallState
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) double X = 0.0;
    UPROPERTY(BlueprintReadOnly) double Y = 0.11;
    UPROPERTY(BlueprintReadOnly) double Z = 0.0;
};

USTRUCT(BlueprintType)
struct FStandreadSimEvent
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) int32 Tick = 0;
    UPROPERTY(BlueprintReadOnly) FString Kind;
    UPROPERTY(BlueprintReadOnly) FString PlayerId;
    UPROPERTY(BlueprintReadOnly) FString TargetId;
};

USTRUCT(BlueprintType)
struct FStandreadSnapshot
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) FString RulesVersion;
    UPROPERTY(BlueprintReadOnly) FString SessionId;
    UPROPERTY(BlueprintReadOnly) int32 Tick = 0;
    UPROPERTY(BlueprintReadOnly) FString AuthorityHash;
    UPROPERTY(BlueprintReadOnly) bool bPaused = false;
    UPROPERTY(BlueprintReadOnly) FString HolderId;
    UPROPERTY(BlueprintReadOnly) FStandreadBallState Ball;
    UPROPERTY(BlueprintReadOnly) TArray<FStandreadPlayerState> Players;
    UPROPERTY(BlueprintReadOnly) TArray<FStandreadSimEvent> Events;
    double ReceivedTimeSeconds = 0.0;
};

USTRUCT(BlueprintType)
struct FStandreadInputCommand
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadWrite) int32 ClientSeq = 0;
    UPROPERTY(BlueprintReadWrite) double X = 0.0;
    UPROPERTY(BlueprintReadWrite) double Z = 0.0;
    UPROPERTY(BlueprintReadWrite) bool bSprint = false;
    UPROPERTY(BlueprintReadWrite) bool bShoot = false;
    UPROPERTY(BlueprintReadWrite) FString PassTargetId;
    UPROPERTY(BlueprintReadWrite) FString SelectId;
    UPROPERTY(BlueprintReadWrite) bool bPause = false;
    UPROPERTY(BlueprintReadWrite) bool bReset = false;
    UPROPERTY(BlueprintReadWrite) bool bStepNow = false;
};

namespace SimProtoCodec
{
    STANDREADSIMBRIDGE_API bool IsSupportedRulesVersion(const FString& RulesVersion);
    STANDREADSIMBRIDGE_API bool DecodeSnapshotJson(const FString& JsonText, FStandreadSnapshot& OutSnapshot, FString& OutError);
    STANDREADSIMBRIDGE_API bool EncodeInputCommandJson(const FStandreadInputCommand& Cmd, FString& OutJson, FString& OutError);
    STANDREADSIMBRIDGE_API bool EncodeSessionModeJson(const FString& RulesVersion, FString& OutJson, FString& OutError);
    STANDREADSIMBRIDGE_API bool EncodePingJson(double ClientTimeMs, FString& OutJson);
    STANDREADSIMBRIDGE_API bool DecodePongJson(const FString& JsonText, double& OutClientTimeMs, int32& OutTick);
}

