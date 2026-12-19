#include "StandreadStadiumActor.h"
#include "Components/StaticMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

AStandreadStadiumActor::AStandreadStadiumActor()
{
    PrimaryActorTick.bCanEverTick = false;
    StadiumMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("StadiumMesh"));
    RootComponent = StadiumMesh;
    StadiumMesh->SetSimulatePhysics(false);
    StadiumMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);

    static ConstructorHelpers::FObjectFinder<UStaticMesh> ArenaAsset(TEXT("/Game/Standread/SM_StandreadArenaOne.SM_StandreadArenaOne"));
    if (ArenaAsset.Succeeded())
    {
        StadiumMesh->SetStaticMesh(ArenaAsset.Object);
    }
    else
    {
        static ConstructorHelpers::FObjectFinder<UStaticMesh> PlaneObj(TEXT("/Engine/BasicShapes/Plane.Plane"));
        if (PlaneObj.Succeeded())
        {
            StadiumMesh->SetStaticMesh(PlaneObj.Object);
            // BasicShapes/Plane is 100x100 cm -> 105m (X) x 68m (Y)
            StadiumMesh->SetWorldScale3D(FVector(105.0f, 68.0f, 1.0f));
        }
    }
}
