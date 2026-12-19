#include "Misc/AutomationTest.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "HAL/PlatformTime.h"
#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "StandreadGameMode.h"
#include "StandreadBallActor.h"
#include "StandreadPlayerActor.h"
#include "StandreadSimBridgeSubsystem.h"
#include "StandreadCoordTransform.h"
#include "SimProtoTypes.h"
#include "PoseSearch/PoseSearchDatabase.h"
#include "PoseSearch/PoseSearchSchema.h"
#include <cmath>

#if WITH_AUTOMATION_TESTS

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FStandreadCodecAndContractsTest,
    "Standread.Runtime.CodecAndContracts",
    EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter
)

bool FStandreadCodecAndContractsTest::RunTest(const FString& /*Parameters*/)
{
    // 1. Valid input command with bStepNow=true
    FStandreadInputCommand Cmd;
    Cmd.ClientSeq = 7;
    Cmd.X = 0.6;
    Cmd.Z = -0.8;
    Cmd.bSprint = true;
    Cmd.bStepNow = true;
    FString Json;
    FString Err;
    TestTrue(TEXT("Valid input command encodes"), SimProtoCodec::EncodeInputCommandJson(Cmd, Json, Err));
    TestTrue(TEXT("Encoded JSON includes stepNow"), Json.Contains(TEXT("\"stepNow\"")));

    // 2. Negative control: out-of-band input vector & NaN rejected
    FStandreadInputCommand BadVec = Cmd;
    BadVec.X = 1.0;
    BadVec.Z = 1.0;
    TestFalse(TEXT("Out-of-band input rejected"), SimProtoCodec::EncodeInputCommandJson(BadVec, Json, Err));
    FStandreadInputCommand NanVec = Cmd;
    NanVec.X = std::nan("");
    TestFalse(TEXT("NaN input rejected"), SimProtoCodec::EncodeInputCommandJson(NanVec, Json, Err));

    // 3. Session mode encoding: V1/V2/V3 accepted, unknown rejected
    TestTrue(TEXT("V1 session_mode valid"), SimProtoCodec::EncodeSessionModeJson(TEXT("standread-football-m1.1-v1"), Json, Err));
    TestTrue(TEXT("V2 session_mode valid"), SimProtoCodec::EncodeSessionModeJson(TEXT("standread-football-m1.3-v2"), Json, Err));
    TestTrue(TEXT("V3 session_mode valid"), SimProtoCodec::EncodeSessionModeJson(TEXT("standread-football-m2.1-v3"), Json, Err));
    TestFalse(TEXT("Unknown rulesVersion rejected"), SimProtoCodec::EncodeSessionModeJson(TEXT("standread-unknown-v9"), Json, Err));

    // 4. Ping / Pong round-trip
    FString PingJson;
    TestTrue(TEXT("Ping encodes"), SimProtoCodec::EncodePingJson(12345.5, PingJson));
    double EchoMs = 0.0;
    int32 PongTick = 0;
    const FString PongJson = TEXT("{\"type\":\"pong\",\"proto\":\"standread.simproto/1\",\"t\":12345.5,\"tick\":42}");
    TestTrue(TEXT("Pong decodes"), SimProtoCodec::DecodePongJson(PongJson, EchoMs, PongTick));
    TestEqual(TEXT("Pong tick matches"), PongTick, 42);
    TestTrue(TEXT("Pong timestamp matches"), FMath::IsNearlyEqual(EchoMs, 12345.5, 1e-4));

    // 5. Snapshot decode positive & negative controls
    const FString GoodSnap = TEXT(
        "{\"type\":\"state_snapshot\",\"proto\":\"standread.simproto/1\","
        "\"rulesVersion\":\"standread-football-m1.3-v2\",\"sessionId\":\"s1\",\"tick\":12,"
        "\"authorityHash\":\"90be01ac\",\"paused\":false,"
        "\"ball\":{\"x\":1.5,\"y\":0.11,\"z\":-2.0},"
        "\"players\":[{\"id\":\"captain\",\"side\":\"home\",\"role\":\"ST\",\"x\":0,\"z\":0,\"vx\":1,\"vz\":0,\"yaw\":0}]}"
    );
    FStandreadSnapshot Snap;
    TestTrue(TEXT("Valid snapshot decodes"), SimProtoCodec::DecodeSnapshotJson(GoodSnap, Snap, Err));
    TestEqual(TEXT("Snapshot tick"), Snap.Tick, 12);
    TestEqual(TEXT("Snapshot players"), Snap.Players.Num(), 1);

    const FString BadHash = GoodSnap.Replace(TEXT("90be01ac"), TEXT("not-hex!"));
    TestFalse(TEXT("Invalid FNV-1a hash rejected"), SimProtoCodec::DecodeSnapshotJson(BadHash, Snap, Err));

    const FString BadRules = GoodSnap.Replace(TEXT("standread-football-m1.3-v2"), TEXT("standread-invalid-v99"));
    TestFalse(TEXT("Unsupported snapshot rulesVersion rejected"), SimProtoCodec::DecodeSnapshotJson(BadRules, Snap, Err));

    const FString MissingBallZ = GoodSnap.Replace(TEXT(",\"z\":-2.0"), TEXT(""));
    TestFalse(TEXT("Missing ball.z rejected"), SimProtoCodec::DecodeSnapshotJson(MissingBallZ, Snap, Err));

    const FString EmptyPlayerId = GoodSnap.Replace(TEXT("\"id\":\"captain\""), TEXT("\"id\":\"\""));
    TestFalse(TEXT("Empty player.id rejected"), SimProtoCodec::DecodeSnapshotJson(EmptyPlayerId, Snap, Err));

    // 6. Verify built Pose Search (Motion Matching) database asset holds all 4 clips
    UPoseSearchDatabase* Db = LoadObject<UPoseSearchDatabase>(nullptr, TEXT("/Game/Standread/MotionMatching/PSD_StandreadLocomotion.PSD_StandreadLocomotion"));
    TestNotNull(TEXT("PSD_StandreadLocomotion loads"), Db);
    if (Db)
    {
        TestNotNull(TEXT("PoseSearchDatabase has valid Schema"), Db->Schema.Get());
        TestEqual(TEXT("PoseSearchDatabase contains 4 locomotion/action clips"), Db->GetNumAnimationAssets(), 4);
    }

    return true;
}

namespace StandreadRuntimeTestHelpers
{
    static UWorld* FindActiveGameWorld()
    {
        if (!GEngine) return nullptr;
        for (const FWorldContext& Ctx : GEngine->GetWorldContexts())
        {
            if (Ctx.World() && (Ctx.WorldType == EWorldType::Game || Ctx.WorldType == EWorldType::PIE))
            {
                return Ctx.World();
            }
        }
        return nullptr;
    }

    static bool WriteEvidenceJson(
        const FString& RulesV3,
        int32 V3Players,
        int32 V3Spawned,
        int32 V2PlayersAfterPrune,
        int32 V2SpawnedAfterPrune,
        double PingRttMs,
        int32 StartTick,
        int32 EndTick,
        const FString& AuthorityHash,
        double BallErrorCm,
        bool bPassed
    )
    {
        const FString RepoRel = FPaths::Combine(FPaths::ProjectDir(), TEXT("../../../docs/standread-next/benchmarks/ue5-pie-simbridge-evidence.json"));
        const FString OutPath = FPaths::ConvertRelativePathToFull(RepoRel);
        const FString Body = FString::Printf(
            TEXT("{\n")
            TEXT("  \"schemaVersion\": \"1.0\",\n")
            TEXT("  \"engine\": \"Unreal Engine 5.8.3\",\n")
            TEXT("  \"mode\": \"-game -NullRHI Automation RunTests Standread.Runtime\",\n")
            TEXT("  \"map\": \"/Game/Maps/L_VerticalSlice_Training\",\n")
            TEXT("  \"simHostUrl\": \"ws://127.0.0.1:8787/sim\",\n")
            TEXT("  \"connected\": true,\n")
            TEXT("  \"pingRttMs\": %.3f,\n")
            TEXT("  \"startTick\": %d,\n")
            TEXT("  \"endTick\": %d,\n")
            TEXT("  \"v3RulesVersion\": \"%s\",\n")
            TEXT("  \"v3SnapshotPlayerCount\": %d,\n")
            TEXT("  \"v3SpawnedActorCount\": %d,\n")
            TEXT("  \"v2SnapshotPlayerCountAfterPrune\": %d,\n")
            TEXT("  \"v2SpawnedActorCountAfterPrune\": %d,\n")
            TEXT("  \"authorityHash\": \"%s\",\n")
            TEXT("  \"ballTransformErrorCm\": %.4f,\n")
            TEXT("  \"passed\": %s\n")
            TEXT("}\n"),
            PingRttMs,
            StartTick,
            EndTick,
            *RulesV3,
            V3Players,
            V3Spawned,
            V2PlayersAfterPrune,
            V2SpawnedAfterPrune,
            *AuthorityHash,
            BallErrorCm,
            bPassed ? TEXT("true") : TEXT("false")
        );
        return FFileHelper::SaveStringToFile(Body, *OutPath, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
    }
}

class FStandreadLiveSimHostLatentCommand : public IAutomationLatentCommand
{
public:
    explicit FStandreadLiveSimHostLatentCommand(FAutomationTestBase* InTest)
        : Test(InTest)
        , StartTime(FPlatformTime::Seconds())
    {}

    virtual bool Update() override
    {
        const double Elapsed = FPlatformTime::Seconds() - StartTime;
        if (Elapsed > 15.0)
        {
            Test->AddError(FString::Printf(TEXT("LiveSimHostGameLoop timed out at phase %d (lastError=%s)"), Phase, *LastBridgeError));
            return true;
        }

        UWorld* World = StandreadRuntimeTestHelpers::FindActiveGameWorld();
        if (!World)
        {
            return false;
        }
        AStandreadGameMode* GM = Cast<AStandreadGameMode>(World->GetAuthGameMode());
        UGameInstance* GI = World->GetGameInstance();
        UStandreadSimBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UStandreadSimBridgeSubsystem>() : nullptr;
        if (!GM || !Bridge)
        {
            return false;
        }
        LastBridgeError = Bridge->GetLastError();

        // Phase 0: Wait for initial connection + first snapshot + spawned stadium/ball
        if (Phase == 0)
        {
            if (!GM->HasStadiumActor() || !GM->HasBallActor()) return false;
            if (!Bridge->IsConnected() || Bridge->GetSnapshotCount() < 1) return false;

            InitialTick = Bridge->GetLatestTick();
            Bridge->SendPing();

            FStandreadInputCommand Cmd;
            Cmd.ClientSeq = 1;
            Cmd.X = 0.6;
            Cmd.Z = -0.8;
            Cmd.bSprint = true;
            Cmd.bStepNow = true;
            Bridge->SendInputCommand(Cmd);

            Phase = 1;
            return false;
        }

        // Phase 1: Wait for pong RTT + tick advance, then switch to V3 22-player
        if (Phase == 1)
        {
            if (Bridge->GetPongCount() < 1 || Bridge->GetLatestTick() <= InitialTick) return false;
            PingRttMs = Bridge->GetTransportRttMs();
            EndTick = Bridge->GetLatestTick();
            Test->TestTrue(TEXT("Ping RTT within [0, 500) ms"), PingRttMs >= 0.0 && PingRttMs < 500.0);

            if (!Bridge->SendSessionMode(TEXT("standread-football-m2.1-v3")))
            {
                Test->AddError(TEXT("Failed to send V3 session_mode"));
                return true;
            }
            Phase = 2;
            return false;
        }

        // Phase 2: Wait for V3 22-player snapshot + GameMode Tick to spawn all 22 actors
        if (Phase == 2)
        {
            if (Bridge->GetLatestRulesVersion() != TEXT("standread-football-m2.1-v3")) return false;
            if (Bridge->GetLatestPlayerCount() != 22 || GM->GetSpawnedPlayerCount() != 22) return false;

            V3RulesVersion = Bridge->GetLatestRulesVersion();
            V3SnapPlayers = Bridge->GetLatestPlayerCount();
            V3SpawnedActors = GM->GetSpawnedPlayerCount();
            LastAuthHash = Bridge->GetLatestAuthorityHash();

            const FStandreadSnapshot& Snap = Bridge->GetLatestSnapshot();
            const StandreadCoord::FVec3d ExpectedBall = StandreadCoord::SimToUEPosition(Snap.Ball.X, Snap.Ball.Y, Snap.Ball.Z);
            if (AStandreadBallActor* Ball = GM->GetBallActor())
            {
                BallErrorCm = FVector::Dist(Ball->GetActorLocation(), FVector(ExpectedBall.X, ExpectedBall.Y, ExpectedBall.Z));
            }
            Test->TestTrue(TEXT("Ball actor matches SimToUEPosition within 25 cm (interp lag)"), BallErrorCm < 25.0);

            if (!Bridge->SendSessionMode(TEXT("standread-football-m1.3-v2")))
            {
                Test->AddError(TEXT("Failed to send V2 session_mode"));
                return true;
            }
            Phase = 3;
            return false;
        }

        // Phase 3: Wait for V2 snapshot + stale actor pruning
        if (Phase == 3)
        {
            if (Bridge->GetLatestRulesVersion() != TEXT("standread-football-m1.3-v2")) return false;
            const int32 V2SnapCount = Bridge->GetLatestPlayerCount();
            const int32 V2Spawned = GM->GetSpawnedPlayerCount();
            if (V2Spawned != V2SnapCount || V2Spawned >= 22) return false;

            const FString Hash = Bridge->GetLatestAuthorityHash();
            const FTCHARToUTF8 HashUtf8(*Hash);
            Test->TestTrue(TEXT("Authority hash is valid 8-char FNV-1a hex"), StandreadCoord::IsFnv1aHashHex(HashUtf8.Get(), static_cast<size_t>(HashUtf8.Length())));

            const bool bWrote = StandreadRuntimeTestHelpers::WriteEvidenceJson(
                V3RulesVersion, V3SnapPlayers, V3SpawnedActors,
                V2SnapCount, V2Spawned, PingRttMs, InitialTick, EndTick,
                Hash, BallErrorCm, !Test->HasAnyErrors()
            );
            Test->TestTrue(TEXT("Evidence JSON written"), bWrote);
            return true;
        }

        return true;
    }

private:
    FAutomationTestBase* Test = nullptr;
    double StartTime = 0.0;
    int32 Phase = 0;
    int32 InitialTick = 0;
    int32 EndTick = 0;
    double PingRttMs = 0.0;
    double BallErrorCm = -1.0;
    FString V3RulesVersion;
    int32 V3SnapPlayers = 0;
    int32 V3SpawnedActors = 0;
    FString LastAuthHash;
    FString LastBridgeError;
};

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FStandreadLiveSimHostGameLoopTest,
    "Standread.Runtime.LiveSimHostGameLoop",
    EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter
)

bool FStandreadLiveSimHostGameLoopTest::RunTest(const FString& /*Parameters*/)
{
    ADD_LATENT_AUTOMATION_COMMAND(FStandreadLiveSimHostLatentCommand(this));
    return true;
}

#endif // WITH_AUTOMATION_TESTS

