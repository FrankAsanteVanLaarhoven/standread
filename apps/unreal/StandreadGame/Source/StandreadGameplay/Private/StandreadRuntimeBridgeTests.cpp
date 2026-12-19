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
#include "Materials/MaterialInterface.h"
#include "RHI.h"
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

    // 7. Verify persistent Home and Away kit material assets load cleanly
    UMaterialInterface* HomeKit = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Standread/M_Kit_Home.M_Kit_Home"));
    UMaterialInterface* AwayKit = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Standread/M_Kit_Away.M_Kit_Away"));
    TestNotNull(TEXT("M_Kit_Home loads"), HomeKit);
    TestNotNull(TEXT("M_Kit_Away loads"), AwayKit);
    if (HomeKit && AwayKit)
    {
        TestTrue(TEXT("M_Kit_Home and M_Kit_Away are distinct assets"), HomeKit != AwayKit);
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

            AStandreadPlayerActor* HomeActor = GM->GetPlayerActor(TEXT("home-9"));
            AStandreadPlayerActor* AwayActor = GM->GetPlayerActor(TEXT("away-9"));
            Test->TestNotNull(TEXT("V3 home-9 actor exists"), HomeActor);
            Test->TestNotNull(TEXT("V3 away-9 actor exists"), AwayActor);
            if (HomeActor && AwayActor)
            {
                UMaterialInterface* HomeMat = HomeActor->GetAppliedKitMaterial();
                UMaterialInterface* AwayMat = AwayActor->GetAppliedKitMaterial();
                Test->TestNotNull(TEXT("home-9 kit material assigned"), HomeMat);
                Test->TestNotNull(TEXT("away-9 kit material assigned"), AwayMat);
                Test->TestTrue(TEXT("home-9 and away-9 use distinct kit materials"), HomeMat != AwayMat);
            }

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

class FStandreadVulkanGameFramePacingCommand : public IAutomationLatentCommand
{
public:
    explicit FStandreadVulkanGameFramePacingCommand(FAutomationTestBase* InTest)
        : Test(InTest)
        , StartTime(FPlatformTime::Seconds())
    {}

    virtual bool Update() override
    {
        const double Now = FPlatformTime::Seconds();
        if (Now - StartTime > 45.0)
        {
            Test->AddError(FString::Printf(TEXT("VulkanGameFramePacing timed out at phase %d (lastError=%s)"), Phase, *LastBridgeError));
            return true;
        }

        UWorld* World = StandreadRuntimeTestHelpers::FindActiveGameWorld();
        if (!World) return false;
        AStandreadGameMode* GM = Cast<AStandreadGameMode>(World->GetAuthGameMode());
        UGameInstance* GI = World->GetGameInstance();
        UStandreadSimBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UStandreadSimBridgeSubsystem>() : nullptr;
        if (!GM || !Bridge) return false;
        LastBridgeError = Bridge->GetLastError();

        if (Phase == 0)
        {
            if (!GM->HasStadiumActor() || !GM->HasBallActor()) return false;
            if (!Bridge->IsConnected() || Bridge->GetSnapshotCount() < 1) return false;
            if (Bridge->GetLatestRulesVersion() != TEXT("standread-football-m2.1-v3"))
            {
                if (!bSentV3)
                {
                    bSentV3 = Bridge->SendSessionMode(TEXT("standread-football-m2.1-v3"));
                    if (!bSentV3)
                    {
                        Test->AddError(TEXT("Failed to send V3 session_mode for Vulkan benchmark"));
                        return true;
                    }
                }
                return false;
            }
            if (Bridge->GetLatestPlayerCount() != 22 || GM->GetSpawnedPlayerCount() != 22) return false;

            StartTick = Bridge->GetLatestTick();
            StartHash = Bridge->GetLatestAuthorityHash();
            if (AStandreadBallActor* Ball = GM->GetBallActor())
            {
                InitialBallLoc = Ball->GetActorLocation();
            }
            Phase = 1;
            WarmupCount = 0;
            LastFrameSec = Now;
            return false;
        }

        auto SendDynamicCommand = [&](int32 Seq, bool bPass)
        {
            const double Angle = (Seq / 140.0) * 1.6;
            FStandreadInputCommand Cmd;
            Cmd.ClientSeq = Seq;
            Cmd.X = FMath::Cos(Angle) * 0.90;
            Cmd.Z = FMath::Sin(Angle) * 0.35;
            Cmd.bSprint = true;
            Cmd.bStepNow = true;
            if (bPass) Cmd.PassTargetId = TEXT("home-10");
            Bridge->SendInputCommand(Cmd);
        };

        if (Phase == 1)
        {
            SendDynamicCommand(++ClientSeq, WarmupCount == 10);
            ++WarmupCount;
            LastFrameSec = Now;
            if (WarmupCount >= 20)
            {
                Phase = 2;
                FrameTimesMs.Reserve(120);
            }
            return false;
        }

        if (Phase == 2)
        {
            const double DeltaMs = (Now - LastFrameSec) * 1000.0;
            LastFrameSec = Now;
            FrameTimesMs.Add(DeltaMs);
            SendDynamicCommand(++ClientSeq, FrameTimesMs.Num() == 40);

            if (FrameTimesMs.Num() >= 120)
            {
                EndTick = Bridge->GetLatestTick();
                EndHash = Bridge->GetLatestAuthorityHash();
                if (AStandreadBallActor* Ball = GM->GetBallActor())
                {
                    BallDisplacementCm = FVector::Dist(InitialBallLoc, Ball->GetActorLocation());
                }
                Bridge->SendSessionMode(TEXT("standread-football-m1.3-v2"));
                Phase = 3;
            }
            return false;
        }

        // Phase 3: Compute stats and persist honest JSON report
        TArray<double> Sorted = FrameTimesMs;
        Sorted.Sort();
        auto Pct = [&](double P) -> double
        {
            if (Sorted.Num() == 0) return 0.0;
            const double K = (Sorted.Num() - 1) * (P / 100.0);
            const int32 F = FMath::FloorToInt(K);
            const int32 C = FMath::Min(F + 1, Sorted.Num() - 1);
            return (F == C) ? Sorted[F] : (Sorted[F] + (Sorted[C] - Sorted[F]) * (K - F));
        };
        double Sum = 0.0;
        for (double V : Sorted) Sum += V;
        const double MeanMs = Sum / FMath::Max(1, Sorted.Num());
        const double P50Ms = Pct(50.0);
        const double P95Ms = Pct(95.0);
        const double P99Ms = Pct(99.0);
        const double MinMs = Sorted.Num() > 0 ? Sorted[0] : 0.0;
        const double MaxMs = Sorted.Num() > 0 ? Sorted.Last() : 0.0;
        const double ImpliedFps = MeanMs > 0.0 ? 1000.0 / MeanMs : 0.0;
        const bool bPassesBudget = (P95Ms <= 16.67);

        FString Top5 = TEXT("[");
        const int32 TopCount = FMath::Min(5, Sorted.Num());
        for (int32 i = 0; i < TopCount; ++i)
        {
            if (i > 0) Top5 += TEXT(", ");
            Top5 += FString::Printf(TEXT("%.3f"), Sorted[Sorted.Num() - 1 - i]);
        }
        Top5 += TEXT("]");

        const FString RhiName = GDynamicRHI ? FString(GDynamicRHI->GetName()) : TEXT("Unknown");
        const bool bPassed = !Test->HasAnyErrors() && Sorted.Num() == 120 && EndTick > StartTick;

        const FString RepoRel = FPaths::Combine(FPaths::ProjectDir(), TEXT("../../../docs/standread-next/benchmarks/ue5-rtx4080-game-1080p.json"));
        const FString OutPath = FPaths::ConvertRelativePathToFull(RepoRel);
        const FString Body = FString::Printf(
            TEXT("{\n")
            TEXT("  \"schemaVersion\": \"1.0\",\n")
            TEXT("  \"engine\": \"Unreal Engine 5.8.3\",\n")
            TEXT("  \"mode\": \"-game -RenderOffScreen -ResX=1920 -ResY=1080 Vulkan runtime (no SceneCapture2D readback)\",\n")
            TEXT("  \"rhi\": \"%s\",\n")
            TEXT("  \"map\": \"/Game/Maps/L_VerticalSlice_Training\",\n")
            TEXT("  \"simHostUrl\": \"ws://127.0.0.1:8787/sim\",\n")
            TEXT("  \"rulesVersion\": \"standread-football-m2.1-v3\",\n")
            TEXT("  \"playerCount\": 22,\n")
            TEXT("  \"warmupFrames\": 20,\n")
            TEXT("  \"measuredFrames\": %d,\n")
            TEXT("  \"startTick\": %d,\n")
            TEXT("  \"endTick\": %d,\n")
            TEXT("  \"startAuthorityHash\": \"%s\",\n")
            TEXT("  \"endAuthorityHash\": \"%s\",\n")
            TEXT("  \"ballDisplacementCm\": %.2f,\n")
            TEXT("  \"timingsMs\": {\n")
            TEXT("    \"mean\": %.3f,\n")
            TEXT("    \"p50\": %.3f,\n")
            TEXT("    \"p95\": %.3f,\n")
            TEXT("    \"p99\": %.3f,\n")
            TEXT("    \"min\": %.3f,\n")
            TEXT("    \"max\": %.3f\n")
            TEXT("  },\n")
            TEXT("  \"top5SlowestFramesMs\": %s,\n")
            TEXT("  \"impliedFpsFromMean\": %.2f,\n")
            TEXT("  \"passes60FpsBudget\": %s,\n")
            TEXT("  \"passed\": %s,\n")
            TEXT("  \"caveat\": \"Measured live AStandreadGameMode + UStandreadSimBridgeSubsystem frame delta in -game -RenderOffScreen 1920x1080 (no SceneCapture2D pixel readback; excludes interactive window swapchain present, Chaos Cloth, and Lumen hardware ray tracing).\"\n")
            TEXT("}\n"),
            *RhiName,
            Sorted.Num(),
            StartTick,
            EndTick,
            *StartHash,
            *EndHash,
            BallDisplacementCm,
            MeanMs, P50Ms, P95Ms, P99Ms, MinMs, MaxMs,
            *Top5,
            ImpliedFps,
            bPassesBudget ? TEXT("true") : TEXT("false"),
            bPassed ? TEXT("true") : TEXT("false")
        );
        const bool bWrote = FFileHelper::SaveStringToFile(Body, *OutPath, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
        Test->TestTrue(TEXT("Vulkan 1080p benchmark JSON written"), bWrote);
        Test->TestTrue(TEXT("Benchmark recorded 120 frames with advancing ticks"), Sorted.Num() == 120 && EndTick > StartTick);
        UE_LOG(LogTemp, Display, TEXT("STANDREAD_GAME_BENCH_DONE: rhi=%s mean_ms=%.3f p50_ms=%.3f p95_ms=%.3f p99_ms=%.3f fps=%.2f pass60=%d"),
            *RhiName, MeanMs, P50Ms, P95Ms, P99Ms, ImpliedFps, bPassesBudget ? 1 : 0);
        return true;
    }

private:
    FAutomationTestBase* Test = nullptr;
    double StartTime = 0.0;
    double LastFrameSec = 0.0;
    int32 Phase = 0;
    bool bSentV3 = false;
    int32 WarmupCount = 0;
    int32 ClientSeq = 0;
    int32 StartTick = 0;
    int32 EndTick = 0;
    FString StartHash;
    FString EndHash;
    FVector InitialBallLoc = FVector::ZeroVector;
    double BallDisplacementCm = 0.0;
    FString LastBridgeError;
    TArray<double> FrameTimesMs;
};

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FStandreadVulkanGameFramePacingTest,
    "Standread.Benchmark.VulkanGameFramePacing",
    EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter
)

bool FStandreadVulkanGameFramePacingTest::RunTest(const FString& /*Parameters*/)
{
    ADD_LATENT_AUTOMATION_COMMAND(FStandreadVulkanGameFramePacingCommand(this));
    return true;
}

#endif // WITH_AUTOMATION_TESTS

